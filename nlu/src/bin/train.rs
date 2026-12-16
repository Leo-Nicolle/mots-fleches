//! Train the UPOS tagger on Universal Dependencies French and emit a model file.

use std::env;

use mots_nlu::Tagger;

/// Read a CoNLL-U file into sentences of `(form, upos)`.
fn read_conllu(path: &str) -> Vec<Vec<(String, String)>> {
    let text = std::fs::read_to_string(path).unwrap_or_else(|e| panic!("{path}: {e}"));
    let mut sents: Vec<Vec<(String, String)>> = Vec::new();
    let mut cur: Vec<(String, String)> = Vec::new();
    for line in text.lines() {
        if line.is_empty() {
            if !cur.is_empty() {
                sents.push(std::mem::take(&mut cur));
            }
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 4 {
            continue;
        }
        // skip multi-word tokens (e.g. "2-3") and empty/ellipsis nodes
        if cols[0].contains('-') || cols[0].contains('.') {
            continue;
        }
        cur.push((cols[1].to_string(), cols[3].to_string()));
    }
    if !cur.is_empty() {
        sents.push(cur);
    }
    sents
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let train_path = args.get(1).cloned().unwrap_or_else(|| {
        eprintln!("usage: train <train.conllu> [test.conllu] [out.bin]");
        std::process::exit(2);
    });
    let test_path = args.get(2).cloned();
    let out_path = args.get(3).cloned().unwrap_or_else(|| "fr-upos.bin".to_string());
    let epochs: usize = args
        .get(4)
        .and_then(|s| s.parse().ok())
        .unwrap_or(5);

    let train = read_conllu(&train_path);
    eprintln!("train: {} sentences, {} tokens", train.len(), train.iter().map(|s| s.len()).sum::<usize>());

    let mut tagger = Tagger::new();
    tagger.train(&train, epochs);
    tagger.finalize();

    fn evaluate(name: &str, tagger: &Tagger, data: &[Vec<(String, String)>]) {
        let mut correct = 0usize;
        let mut total = 0usize;
        for sent in data {
            let tokens: Vec<String> = sent.iter().map(|(w, _)| w.clone()).collect();
            let preds = tagger.tag(&tokens);
            for (i, (_w, gold)) in sent.iter().enumerate() {
                total += 1;
                if preds[i] == *gold {
                    correct += 1;
                }
            }
        }
        eprintln!("{name} accuracy: {correct}/{total} = {:.2}%", 100.0 * correct as f64 / total as f64);
    }

    evaluate("train", &tagger, &train);
    if let Some(p) = &test_path {
        let test = read_conllu(p);
        evaluate("test", &tagger, &test);
    }

    let bytes = tagger.to_bytes();
    std::fs::write(&out_path, &bytes).unwrap_or_else(|e| panic!("write {out_path}: {e}"));
    eprintln!("wrote {out_path} ({} bytes)", bytes.len());
}
