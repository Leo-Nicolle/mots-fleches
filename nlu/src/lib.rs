//! Averaged-perceptron UPOS tagger — a from-scratch port of spaCy's part-of-speech
//! tagger, trained on Universal Dependencies. Pure `std`, no dependencies, so it
//! compiles to a tiny WASM module for use in the definition worker.
//!
//! The model is a fixed-size feature-hashed perceptron: features (word, prefixes,
//! suffixes, shape, context words, previous predicted tags) are hashed into
//! `N_HASH` buckets, each holding one weight per UPOS tag.

use std::collections::HashMap;

/// Universal part-of-speech tags (UPOS), in the order spaCy/UD use.
pub const TAGS: [&str; 17] = [
    "ADJ", "ADP", "ADV", "AUX", "CCONJ", "DET", "INTJ", "NOUN", "NUM", "PART",
    "PRON", "PROPN", "PUNCT", "SCONJ", "SYM", "VERB", "X",
];

/// Number of hash buckets for the feature space.
pub const N_HASH: usize = 1 << 17;

const START: &str = "<S>";
const START2: &str = "<S2>";

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x1_0000_01b3);
    }
    h
}

fn feature_index(feature: &str) -> usize {
    (fnv1a(feature.as_bytes()) % N_HASH as u64) as usize
}

fn prefix(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

fn suffix(s: &str, n: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    chars[chars.len().saturating_sub(n)..].iter().collect()
}

/// Encode a token's features into `out` (hashed later by the caller).
fn features(out: &mut Vec<String>, tokens: &[String], i: usize, prev: &str, prev2: &str) {
    let w = &tokens[i];
    let low = w.to_lowercase();
    let l = low.chars().count();

    out.push("bias".to_string());
    out.push(format!("w={low}"));
    out.push(format!("pre1={}", prefix(&low, 1)));
    if l >= 2 {
        out.push(format!("pre2={}", prefix(&low, 2)));
    }
    if l >= 3 {
        out.push(format!("pre3={}", prefix(&low, 3)));
    }
    out.push(format!("suf1={}", suffix(&low, 1)));
    if l >= 2 {
        out.push(format!("suf2={}", suffix(&low, 2)));
    }
    if l >= 3 {
        out.push(format!("suf3={}", suffix(&low, 3)));
    }
    if low.chars().all(|c| c.is_ascii_digit()) {
        out.push("shape=digit".to_string());
    }
    if w.chars().next().map_or(false, |c| c.is_uppercase()) {
        out.push("shape=cap".to_string());
    }
    if w.contains('-') {
        out.push("shape=hyphen".to_string());
    }
    if i > 0 {
        out.push(format!("prev={}", tokens[i - 1].to_lowercase()));
    } else {
        out.push(format!("prev={START}"));
    }
    if i + 1 < tokens.len() {
        out.push(format!("next={}", tokens[i + 1].to_lowercase()));
    } else {
        out.push(format!("next={START}"));
    }
    out.push(format!("ptag={prev}"));
    out.push(format!("p2tag={prev2}"));
}

#[derive(Clone)]
pub struct Tagger {
    tags: Vec<String>,
    tag_of: HashMap<String, usize>,
    n_tags: usize,
    /// `w[idx * n_tags + tag]` — running (unaveraged) weight.
    w: Vec<f32>,
    /// Averaged-perceptron accumulator.
    w_sum: Vec<f64>,
    /// Last update timestamp per hash bucket.
    tstamp: Vec<u32>,
    t: u32,
    finalized: bool,
}

impl Default for Tagger {
    fn default() -> Self {
        Self::new()
    }
}

impl Tagger {
    pub fn new() -> Self {
        let tags: Vec<String> = TAGS.iter().map(|s| s.to_string()).collect();
        let tag_of: HashMap<String, usize> = tags
            .iter()
            .enumerate()
            .map(|(i, t)| (t.clone(), i))
            .collect();
        let n_tags = tags.len();
        Tagger {
            tags,
            tag_of,
            n_tags,
            w: vec![0.0; N_HASH * n_tags],
            w_sum: vec![0.0; N_HASH * n_tags],
            tstamp: vec![0; N_HASH],
            t: 0,
            finalized: false,
        }
    }

    pub fn n_tags(&self) -> usize {
        self.n_tags
    }

    pub fn tag_names(&self) -> &[String] {
        &self.tags
    }

    /// Score each tag for a token, given the feature indices of that token.
    fn scores(&self, feat_indices: &[usize], out: &mut [f32]) {
        out.fill(0.0);
        for &idx in feat_indices {
            let base = idx * self.n_tags;
            for tag in 0..self.n_tags {
                out[tag] += self.w[base + tag];
            }
        }
    }

    /// Train on one token with its gold tag (greedy left-to-right prediction).
    fn update(&mut self, tokens: &[String], i: usize, gold: usize, prev: &str, prev2: &str) -> usize {
        let mut feats = Vec::with_capacity(20);
        features(&mut feats, tokens, i, prev, prev2);
        let mut idxs: Vec<usize> = feats.iter().map(|f| feature_index(f)).collect();
        idxs.sort_unstable();
        idxs.dedup();

        let mut sc = vec![0.0f32; self.n_tags];
        self.scores(&idxs, &mut sc);
        let pred = (0..self.n_tags)
            .max_by(|&a, &b| sc[a].partial_cmp(&sc[b]).unwrap_or(std::cmp::Ordering::Equal))
            .unwrap_or(0);

        if pred != gold {
            // Commit accumulated weights up to now for the touched buckets.
            for &idx in &idxs {
                for tag in 0..self.n_tags {
                    let j = idx * self.n_tags + tag;
                    self.w_sum[j] += self.w[j] as f64 * (self.t - self.tstamp[idx]) as f64;
                }
                self.tstamp[idx] = self.t;
            }
            for &idx in &idxs {
                self.w[idx * self.n_tags + gold] += 1.0;
                self.w[idx * self.n_tags + pred] -= 1.0;
            }
        }
        self.t += 1;
        pred
    }

    /// Train on a corpus of sentences (`(word, gold_upos)`), for `epochs`.
    pub fn train(&mut self, corpus: &[Vec<(String, String)>], epochs: usize) {
        for _ in 0..epochs {
            for sent in corpus {
                let tokens: Vec<String> = sent.iter().map(|(w, _)| w.clone()).collect();
                let mut prev = START.to_string();
                let mut prev2 = START2.to_string();
                for (i, (_w, gold)) in sent.iter().enumerate() {
                    let g = *self.tag_of.get(gold).unwrap_or(&self.tag_of["X"]);
                    let pred = self.update(&tokens, i, g, &prev, &prev2);
                    prev2 = prev.clone();
                    prev = self.tags[pred].clone();
                }
            }
        }
    }

    /// Average the weights into `w`; call once after training.
    pub fn finalize(&mut self) {
        if self.finalized {
            return;
        }
        for idx in 0..N_HASH {
            for tag in 0..self.n_tags {
                let j = idx * self.n_tags + tag;
                self.w_sum[j] += self.w[j] as f64 * (self.t.saturating_sub(self.tstamp[idx])) as f64;
                self.w[j] = (self.w_sum[j] / (self.t.max(1) as f64)) as f32;
            }
        }
        self.finalized = true;
    }

    /// Predict the UPOS tag of each token (greedy).
    pub fn tag(&self, tokens: &[String]) -> Vec<String> {
        let mut out = Vec::with_capacity(tokens.len());
        let mut prev = START.to_string();
        let mut prev2 = START2.to_string();
        let mut feats = Vec::with_capacity(20);
        let mut sc = vec![0.0f32; self.n_tags];
        for i in 0..tokens.len() {
            feats.clear();
            features(&mut feats, tokens, i, &prev, &prev2);
            let mut idxs: Vec<usize> = feats.iter().map(|f| feature_index(f)).collect();
            idxs.sort_unstable();
            idxs.dedup();
            self.scores(&idxs, &mut sc);
            let pred = (0..self.n_tags)
                .max_by(|&a, &b| sc[a].partial_cmp(&sc[b]).unwrap_or(std::cmp::Ordering::Equal))
                .unwrap_or(0);
            prev2 = prev.clone();
            prev = self.tags[pred].clone();
            out.push(self.tags[pred].clone());
        }
        out
    }

    /// Serialize the finalized model to a compact little-endian binary.
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut b = Vec::with_capacity(8 + 4 + 4 * self.n_tags + 4 * self.w.len());
        b.extend_from_slice(&(self.n_tags as u32).to_le_bytes());
        for tag in &self.tags {
            b.extend_from_slice(&(tag.len() as u32).to_le_bytes());
            b.extend_from_slice(tag.as_bytes());
        }
        b.extend_from_slice(&(N_HASH as u32).to_le_bytes());
        for &w in &self.w {
            b.extend_from_slice(&w.to_le_bytes());
        }
        b
    }

    /// Load a finalized model from `to_bytes`.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        let mut off = 0;
        let rd_u32 = |off: &mut usize| -> u32 {
            let v = u32::from_le_bytes([bytes[*off], bytes[*off + 1], bytes[*off + 2], bytes[*off + 3]]);
            *off += 4;
            v
        };
        let n_tags = rd_u32(&mut off) as usize;
        let mut tags = Vec::with_capacity(n_tags);
        for _ in 0..n_tags {
            let len = rd_u32(&mut off) as usize;
            tags.push(String::from_utf8_lossy(&bytes[off..off + len]).to_string());
            off += len;
        }
        let n_hash = rd_u32(&mut off) as usize;
        let mut w = vec![0.0f32; n_hash * n_tags];
        for slot in w.iter_mut() {
            *slot = f32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]]);
            off += 4;
        }
        let tag_of: HashMap<String, usize> = tags.iter().enumerate().map(|(i, t)| (t.clone(), i)).collect();
        Ok(Tagger {
            tags,
            tag_of,
            n_tags,
            w,
            w_sum: Vec::new(),
            tstamp: Vec::new(),
            t: 0,
            finalized: true,
        })
    }
}

// ── WASM interface ──────────────────────────────────────────────────────────
// Raw `extern "C"` exports with manual memory management, so no `wasm-bindgen`
// glue is needed. The JS side allocates buffers with `nlu_alloc`, copies bytes
// in, and reads the tag string back out of a caller-provided output buffer.

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::Tagger;
    use std::alloc::{alloc, dealloc, Layout};
    use std::sync::OnceLock;

    static TAGGER: OnceLock<Tagger> = OnceLock::new();

    #[no_mangle]
    pub extern "C" fn nlu_alloc(len: usize) -> *mut u8 {
        let layout = Layout::from_size_align(len.max(1), 1).unwrap();
        unsafe { alloc(layout) }
    }

    #[no_mangle]
    pub extern "C" fn nlu_dealloc(ptr: *mut u8, len: usize) {
        if ptr.is_null() {
            return;
        }
        let layout = Layout::from_size_align(len.max(1), 1).unwrap();
        unsafe { dealloc(ptr, layout) };
    }

    /// Load the tagger model bytes (from `to_bytes`). Returns 0 on success.
    #[no_mangle]
    pub extern "C" fn nlu_load(ptr: *const u8, len: usize) -> u32 {
        let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
        match Tagger::from_bytes(bytes) {
            Ok(t) => {
                let _ = TAGGER.set(t);
                0
            }
            Err(_) => 1,
        }
    }

    /// Tag a NUL-separated list of tokens. Writes NUL-separated UPOS tags into
    /// `out_ptr` (capacity `out_cap`) and returns the number of bytes written.
    #[no_mangle]
    pub extern "C" fn nlu_tag(in_ptr: *const u8, in_len: usize, out_ptr: *mut u8, out_cap: usize) -> usize {
        let input = unsafe { std::slice::from_raw_parts(in_ptr, in_len) };
        let s = std::str::from_utf8(input).unwrap_or("");
        let tokens: Vec<String> = s.split('\0').filter(|t| !t.is_empty()).map(|t| t.to_string()).collect();
        let out = match TAGGER.get() {
            Some(t) => t.tag(&tokens).join("\0"),
            None => return 0,
        };
        let bytes = out.as_bytes();
        let n = bytes.len().min(out_cap);
        unsafe { std::ptr::copy_nonoverlapping(bytes.as_ptr(), out_ptr, n) };
        n
    }
}
