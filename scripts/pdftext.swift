import PDFKit
for a in CommandLine.arguments.dropFirst() { if let d = PDFDocument(url: URL(fileURLWithPath: a)) { print(d.string ?? "") } }
