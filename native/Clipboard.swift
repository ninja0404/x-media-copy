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
    let audio: Bool?
    let duration: Double?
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

func receiveFile(_ url: URL, end: String = "finish", remaining: Int = limit) throws -> Int {
    guard files.createFile(atPath: url.path, contents: nil, attributes: [.posixPermissions: 0o600]) else {
        throw CopyError("无法创建缓存文件")
    }
    let output = try FileHandle(forWritingTo: url)
    var count = 0
    while true {
        try reply(["ok": true])
        let message = try receive()
        if message.action == end {
            try output.close()
            guard count > 0, count == message.size else { throw CopyError("文件不完整") }
            return count
        }
        guard message.action == "chunk", let encoded = message.data,
              let data = Data(base64Encoded: encoded), !data.isEmpty else { throw CopyError("媒体数据异常") }
        count += data.count
        guard count <= remaining else { throw CopyError("文件超过 512 MB") }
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

func validateMovie(_ asset: AVURLAsset) async throws -> (AVAssetTrack, CMTime) {
    let stream = try FileHandle(forReadingFrom: asset.url)
    let header = try stream.read(upToCount: 12)
    try stream.close()
    guard header?.dropFirst(4).prefix(4) == Data("ftyp".utf8) else {
        throw CopyError("未收到有效的 MP4 视频")
    }
    let duration = try await asset.load(.duration)
    guard duration.isNumeric, duration > .zero, let track = try await asset.loadTracks(withMediaType: .video).first else {
        throw CopyError("视频不完整或没有画面")
    }
    return (track, duration)
}

func assembleVideo(_ video: AVAssetTrack, audio: URL?, duration: Double, output: URL) async throws {
    let composition = AVMutableComposition()
    func insert(_ source: AVAssetTrack, type: AVMediaType) async throws {
        let range = try await source.load(.timeRange)
        guard range.duration.isNumeric, abs(range.duration.seconds - duration) < 0.5,
              let track = composition.addMutableTrack(withMediaType: type, preferredTrackID: kCMPersistentTrackID_Invalid)
        else { throw CopyError("视频分片时长不完整") }
        try track.insertTimeRange(range, of: source, at: .zero)
        if type == .video { track.preferredTransform = try await source.load(.preferredTransform) }
    }
    try await insert(video, type: .video)
    if let audio {
        let audioAsset = AVURLAsset(url: audio)
        defer { withExtendedLifetime(audioAsset) {} }
        guard let track = try await audioAsset.loadTracks(withMediaType: .audio).first
        else { throw CopyError("未收到完整音轨") }
        try await insert(track, type: .audio)
    }
    guard let session = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetPassthrough)
    else { throw CopyError("无法合成 MP4") }
    if #available(macOS 15, *) {
        try await session.export(to: output, as: .mp4)
    } else {
        session.outputURL = output
        session.outputFileType = .mp4
        await session.export()
        guard session.status == .completed else { throw CopyError("无法合成 MP4") }
    }
    let exported = AVURLAsset(url: output)
    let (_, length) = try await validateMovie(exported)
    guard abs(length.seconds - duration) < 0.5 else { throw CopyError("合成视频时长异常") }
    if audio != nil {
        guard let sound = try await exported.loadTracks(withMediaType: .audio).first,
              abs(try await sound.load(.timeRange).duration.seconds - duration) < 0.5
        else { throw CopyError("合成视频缺少完整音轨") }
    }
}

struct GIFFrame {
    let time: CMTime
    var tick: Int64 { time.convertScale(100, method: .roundHalfAwayFromZero).value }
}

func gifFrames(_ track: AVAssetTrack, duration: CMTime) async throws -> (frames: [GIFFrame], end: Int64) {
    let ticksPerFrame: Int64 = 100 / 20
    var frames: [GIFFrame] = []
    var last: GIFFrame?
    for segment in try await track.load(.segments) where !segment.isEmpty {
        let mapping = segment.timeMapping
        guard let cursor = track.makeSampleCursor(presentationTimeStamp: mapping.source.start) else {
            throw CopyError("无法读取动图时间轴")
        }
        // The cursor uses media time, while AVAssetImageGenerator expects the edited movie timeline.
        func movieTime(_ time: CMTime) -> CMTime {
            CMTimeMapTimeFromRangeToRange(time, fromRange: mapping.source, toRange: mapping.target)
        }
        repeat {
            let pts = cursor.presentationTimeStamp
            guard pts < mapping.source.end else { break }
            let time = movieTime(max(pts, mapping.source.start))
            guard time.isNumeric, time >= .zero else { throw CopyError("动图时间戳异常") }
            if time >= duration { break }
            let frame = GIFFrame(time: time)
            last = frame
            if let previous = frames.last, frame.tick / ticksPerFrame == previous.tick / ticksPerFrame { continue }
            frames.append(frame)
        } while cursor.stepInPresentationOrder(byCount: 1) == 1
    }
    if frames.count == 1, let last, last.time > frames[0].time { frames.append(last) }
    guard frames.count >= 2, let first = track.makeSampleCursorAtFirstSampleInDecodeOrder(),
          let final = track.makeSampleCursorAtLastSampleInDecodeOrder() else {
        throw CopyError("没有足够的画面生成多帧 GIF")
    }
    // With B-frames the last displayed sample may not be the last one in decode order.
    let span = final.decodeTimeStamp + final.currentSampleDuration - first.decodeTimeStamp
    let end = min(duration, frames[0].time + span)
    guard end.isNumeric, end > frames[frames.count - 1].time else { throw CopyError("动图时长异常") }
    return (frames, end.convertScale(100, method: .roundHalfAwayFromZero).value)
}

func makeGIF(_ asset: AVAsset, track: AVAssetTrack, duration: CMTime, output: URL) async throws {
    guard duration.seconds <= 60 else { throw CopyError("动图超过 60 秒，无法转换") }
    let (frames, end) = try await gifFrames(track, duration: duration)
    let count = frames.count
    guard let destination = CGImageDestinationCreateWithURL(output as CFURL, UTType.gif.identifier as CFString, count, nil) else {
        throw CopyError("无法创建 GIF 文件")
    }
    CGImageDestinationSetProperties(destination, [
        kCGImagePropertyGIFDictionary: [
            kCGImagePropertyGIFLoopCount: 0,
            kCGImagePropertyGIFHasGlobalColorMap: false
        ]
    ] as CFDictionary)
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: 640, height: 640)
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero
    var written = 0
    for await result in generator.images(for: frames.map(\.time)) {
        switch result {
        case let .success(requested, image, _):
            guard written < count, requested == frames[written].time else { throw CopyError("GIF 帧顺序异常") }
            let next = written + 1 < count ? frames[written + 1].tick : end
            let delay = Double(max(2, next - frames[written].tick)) / 100
            autoreleasepool {
                let properties = [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: delay]] as CFDictionary
                CGImageDestinationAddImage(destination, image, properties)
            }
            written += 1
        case let .failure(_, error):
            throw CopyError("无法读取动图第 \(written + 1) 帧（\((error as NSError).code)）")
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
            try reply(["ok": true, "hls": true])
            return
        }
        guard request.action == "begin", let kind = request.kind, ["photo", "gif", "video", "hls"].contains(kind),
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
        let audio = kind == "hls" && request.audio == true ? folder.appendingPathComponent("audio.mp4") : nil
        let bytes = try receiveFile(input, end: audio == nil ? "finish" : "audio")
        if let audio { _ = try receiveFile(audio, remaining: limit - bytes) }
        let base = folder.appendingPathComponent("X-" + id)
        let file: URL
        if kind == "photo" {
            file = try base.appendingPathExtension(imageFormat(input))
            try files.moveItem(at: input, to: file)
        } else {
            let asset = AVURLAsset(url: input)
            defer { withExtendedLifetime(asset) {} }
            let (track, duration) = try await validateMovie(asset)
            if kind == "gif" {
                file = base.appendingPathExtension("gif")
                try await makeGIF(asset, track: track, duration: duration, output: file)
                try files.removeItem(at: input)
            } else if kind == "hls" {
                guard let expected = request.duration, expected > 0 else { throw CopyError("未收到视频时长") }
                file = base.appendingPathExtension("mp4")
                try await assembleVideo(track, audio: audio, duration: expected, output: file)
                try files.removeItem(at: input)
                if let audio { try files.removeItem(at: audio) }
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
