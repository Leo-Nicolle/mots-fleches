use mots_nlu::Tagger;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let model = &args[1];
    let words = &args[2..];
    let bytes = std::fs::read(model).unwrap();
    let t = Tagger::from_bytes(&bytes).unwrap();
    let tags = t.tag(&words.iter().map(|s| s.to_string()).collect::<Vec<_>>());
    for (w, tag) in words.iter().zip(&tags) {
        println!("{w}\t{tag}");
    }
}
