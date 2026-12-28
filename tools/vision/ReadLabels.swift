// Build G. One stdin JPEG, one JSON response, then exit. No file or URL inputs.
import Foundation
import ImageIO
import Vision

struct Box: Encodable {
    let x, y, width, height: Double
}

struct Line: Encodable {
    let text: String
    let confidence: Float
    let box: Box
}

struct Result: Encodable {
    let lines: [Line]
}

func decode() -> CGImage? {
    // read(upToCount:) may return a short pipe read before EOF.
    let limit = 2 * 1024 * 1024
    var bytes = Data()
    while bytes.count <= limit {
        let chunk = FileHandle.standardInput.readData(ofLength: min(65536, limit + 1 - bytes.count))
        if chunk.isEmpty { break }
        bytes.append(chunk)
    }
    let options = [kCGImageSourceShouldCache: false] as CFDictionary
    guard bytes.count <= limit, bytes.starts(with: [0xff, 0xd8, 0xff]),
          bytes.suffix(2).elementsEqual([0xff, 0xd9]),
          let src = CGImageSourceCreateWithData(bytes as CFData, options),
          CGImageSourceGetType(src) == "public.jpeg" as CFString,
          CGImageSourceGetCount(src) == 1, CGImageSourceGetStatus(src) == .statusComplete,
          let props = CGImageSourceCopyPropertiesAtIndex(src, 0, options) as? [CFString: Any],
          let w = props[kCGImagePropertyPixelWidth] as? Int,
          let h = props[kCGImagePropertyPixelHeight] as? Int,
          (1...2048).contains(w), (1...2048).contains(h),
          (props[kCGImagePropertyOrientation] as? Int ?? 1) == 1,
          let image = CGImageSourceCreateImageAtIndex(src, 0, options),
          image.width == w, image.height == h else { return nil }
    return image
}

func recognize(_ image: CGImage) throws -> Data {
    let request = VNRecognizeTextRequest()
    request.revision = VNRecognizeTextRequestRevision3
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    request.usesLanguageCorrection = true
    try VNImageRequestHandler(cgImage: image).perform([request])
    var lines = [Line]()
    let forbidden = CharacterSet.controlCharacters.union(.newlines).union(.illegalCharacters)
    let bounds = CGRect(x: 0, y: 0, width: 1, height: 1)
    for observation in request.results ?? [] {
        guard let best = observation.topCandidates(1).first, (0...1).contains(best.confidence) else { continue }
        let text = best.string.trimmingCharacters(in: .whitespaces)
        // Omit overlong or unsafe text instead of changing the evidence.
        guard !text.isEmpty, text.utf16.count <= 180, text.rangeOfCharacter(from: forbidden) == nil else { continue }
        let rect = observation.boundingBox.intersection(bounds)
        guard !rect.isEmpty else { continue }
        // Vision uses lower-left coordinates. The web image uses top-left.
        let box = Box(x: rect.minX, y: 1 - rect.maxY, width: rect.width, height: rect.height)
        lines.append(Line(text: text, confidence: best.confidence, box: box))
        if lines.count == 80 { break }
    }
    return try JSONEncoder().encode(Result(lines: lines))
}

guard CommandLine.arguments.count == 1, let image = decode() else { exit(2) }
do {
    let response = try recognize(image)
    guard response.count <= 96 * 1024 else { exit(3) }
    FileHandle.standardOutput.write(response)
} catch {
    exit(3)
}
