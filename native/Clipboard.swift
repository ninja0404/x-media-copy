import AppKit
import AVFoundation
import ImageIO
import UniformTypeIdentifiers

struct CopyError: LocalizedError {
    let errorDescription: String?
    init(_ text: String) { errorDescription = text }
}

struct Message: Decodable {
    let action: String
    let kind: String?
    let id: String?
    let data: String?
    let size: Int?
}

let files = FileManager.default
let limit = 512 * 1024 * 1024

func readBytes(_ count: Int) throws -> Data {
    var bytes = Data()
    while bytes.count < count {
        guard let chunk = try FileHandle.standardInput.read(upToCount: count - bytes.count), !chunk.isEmpty else {
            throw CopyError("传输已中断")
        }
        bytes.append(chunk)
    }
    return bytes
}

func receive() throws -> Message {
    let size = try readBytes(4).withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) }
    guard (1...1048576).contains(size) else { throw CopyError("消息长度异常") }
    return try JSONDecoder().decode(Message.self, from: readBytes(Int(size)))
}

func reply(_ fields: [String: Any]) throws {
    let body = try JSONSerialization.data(withJSONObject: fields)
    var count = UInt32(body.count)
    var packet = Data(bytes: &count, count: 4)
    packet.append(body)
    try FileHandle.standardOutput.write(contentsOf: packet)
}

func receiveFile(_ url: URL) throws {
    guard files.createFile(atPath: url.path, contents: nil, attributes: [.posixPermissions: 0o600]) else {
        throw CopyError("无法创建缓存文件")
    }
    let output = try FileHandle(forWritingTo: url)
    var count = 0
    while true {
        try reply(["ok": true])
        let message = try receive()
        if message.action == "finish" {
            try output.close()
            guard count > 0, count == message.size else { throw CopyError("文件不完整") }
            return
        }
        guard message.action == "chunk", let encoded = message.data,
              let data = Data(base64Encoded: encoded), !data.isEmpty else { throw CopyError("媒体数据异常") }
        count += data.count
        guard count <= limit else { throw CopyError("文件超过 512 MB") }
        try output.write(contentsOf: data)
    }
}

func imageFormat(_ url: URL, animated: Bool = false) throws -> String {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          CGImageSourceGetStatus(source) == .statusComplete,
          let type = CGImageSourceGetType(source) as String?,
          let ext = UTType(type)?.preferredFilenameExtension,
          ["jpg", "jpeg", "gif", "png", "webp", "avif"].contains(ext),
          CGImageSourceGetCount(source) > 0,
          CGImageSourceCopyPropertiesAtIndex(source, 0, nil) != nil else {
        throw CopyError("未收到有效的图片")
    }
    if animated && (ext != "gif" || CGImageSourceGetCount(source) < 2) {
        throw CopyError("未能生成多帧 GIF")
    }
    return ext == "jpeg" ? "jpg" : ext
}

func validateMovie(_ asset: AVURLAsset) async throws -> Double {
    let stream = try FileHandle(forReadingFrom: asset.url)
    let header = try stream.read(upToCount: 12)
    try stream.close()
    guard header?.dropFirst(4).prefix(4) == Data("ftyp".utf8) else {
        throw CopyError("未收到有效的 MP4 视频")
    }
    let duration = try await asset.load(.duration).seconds
    guard duration.isFinite, duration > 0, try await !asset.loadTracks(withMediaType: .video).isEmpty else {
        throw CopyError("视频不完整或没有画面")
    }
    return duration
}

func makeGIF(_ asset: AVAsset, duration: Double, output: URL) async throws {
    guard duration <= 60 else { throw CopyError("动图超过 60 秒，无法转换") }
    let fps: CMTimeScale = 20
    let count = Int((duration * Double(fps)).rounded())
    guard count >= 2 else { throw CopyError("视频太短，无法生成多帧 GIF") }
    guard let destination = CGImageDestinationCreateWithURL(output as CFURL, UTType.gif.identifier as CFString, count, nil) else {
        throw CopyError("无法创建 GIF 文件")
    }
    CGImageDestinationSetProperties(destination, [
        kCGImagePropertyGIFDictionary: [
            kCGImagePropertyGIFLoopCount: 0,
            kCGImagePropertyGIFHasGlobalColorMap: false
        ]
    ] as CFDictionary)
    let properties = [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: 1 / Double(fps)]] as CFDictionary
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: 640, height: 640)
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero
    let times = (0..<count).map { CMTime(value: Int64($0), timescale: fps) }
    var written = 0
    for await result in generator.images(for: times) {
        switch result {
        case let .success(requested, image, _):
            guard written < count, requested == times[written] else { throw CopyError("GIF 帧顺序异常") }
            autoreleasepool { CGImageDestinationAddImage(destination, image, properties) }
            written += 1
        case .failure:
            throw CopyError("无法读取动图画面")
        }
    }
    guard written == count, CGImageDestinationFinalize(destination) else { throw CopyError("GIF 转换失败") }
    _ = try imageFormat(output, animated: true)
}

func cleanOldFiles(_ directory: URL) throws {
    let expiry = Date(timeIntervalSinceNow: -86400)
    for folder in try files.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.creationDateKey]) {
        guard UUID(uuidString: folder.lastPathComponent) != nil,
              let created = try folder.resourceValues(forKeys: [.creationDateKey]).creationDate,
              created < expiry else { continue }
        try files.removeItem(at: folder)
    }
}

@main
struct Clipboard {
    @MainActor static func copy() async throws {
        let request = try receive()
        if request.action == "ping" {
            try reply(["ok": true])
            return
        }
        guard request.action == "begin", let kind = request.kind, ["photo", "gif", "video"].contains(kind),
              let id = request.id, id.range(of: #"\A[a-zA-Z0-9_-]{1,96}\z"#, options: .regularExpression) != nil
        else { throw CopyError("无效的媒体标识") }

        #if TESTING
        let root = URL(fileURLWithPath: ProcessInfo.processInfo.environment["XMC_TEST_DIR"]!)
        let board = NSPasteboard(name: .init("local.x_media_copy.test." + root.lastPathComponent))
        #else
        let root = try files.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("local.x_media_copy", isDirectory: true)
        let board = NSPasteboard.general
        #endif

        let initialChange = board.changeCount
        let folder = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try files.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        var keep = false
        defer {
            if !keep { try? files.removeItem(at: folder) }
        }
        let input = folder.appendingPathComponent(kind == "photo" ? "input" : "input.mp4")
        try receiveFile(input)
        let base = folder.appendingPathComponent("X-" + id)
        let file: URL
        if kind == "photo" {
            file = try base.appendingPathExtension(imageFormat(input))
            try files.moveItem(at: input, to: file)
        } else {
            let asset = AVURLAsset(url: input)
            let duration = try await validateMovie(asset)
            if kind == "gif" {
                file = base.appendingPathExtension("gif")
                try await makeGIF(asset, duration: duration, output: file)
                try files.removeItem(at: input)
            } else {
                file = base.appendingPathExtension("mp4")
                try files.moveItem(at: input, to: file)
            }
        }

        let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        guard size > 0 else { throw CopyError("文件为空") }
        guard board.changeCount == initialChange else { throw CopyError("剪贴板已有新内容，已取消本次复制") }
        board.clearContents()
        guard board.writeObjects([file as NSURL]) else { throw CopyError("写入剪贴板失败") }
        keep = true
        #if TESTING
        guard board.string(forType: .fileURL) == file.absoluteString else { throw CopyError("文件剪贴板验证失败") }
        #endif
        try reply(["ok": true, "format": file.pathExtension.uppercased(), "size": size])
        do { try cleanOldFiles(root) } catch { NSLog("X Media Copy cache: %@", error.localizedDescription) }
    }

    static func main() async {
        do { try await copy() }
        catch { try? reply(["ok": false, "error": error.localizedDescription]) }
    }
}
