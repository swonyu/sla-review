import Foundation
import PDFKit

// Read the same tagged files as macOS Preview, in the order PDFKit returns them.
let texts = CommandLine.arguments.dropFirst().map { path in
    guard let document = PDFDocument(url: URL(fileURLWithPath: path)),
          document.pageCount == 1, let text = document.string else {
        fatalError("Expected a single searchable page in \(path)")
    }
    return text
}
FileHandle.standardOutput.write(try JSONEncoder().encode(texts))
