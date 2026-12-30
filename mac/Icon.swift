import CoreGraphics
import Foundation
import ImageIO

// Draw each scale from vectors; no app artwork or downloaded icons are needed.
let directory = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let space = CGColorSpace(name: CGColorSpace.sRGB)!
for pt in [16, 32, 128, 256, 512] {
    for factor in [1, 2] {
        let size = pt * factor
        let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
                            bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.scaleBy(x: CGFloat(size)/1024, y: CGFloat(size)/1024)
        let base = CGPath(roundedRect: CGRect(x: 90, y: 90, width: 844, height: 844),
                          cornerWidth: 190, cornerHeight: 190, transform: nil)
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -0.015 * CGFloat(size)), blur: 0.025 * CGFloat(size),
                      color: CGColor(gray: 0, alpha: 0.22))
        ctx.addPath(base)
        ctx.fillPath()
        ctx.restoreGState()
        ctx.addPath(base)
        ctx.clip()
        let sea = CGGradient(colorSpace: space, colorComponents: [
            0.10, 0.26, 0.33, 1, 0.038, 0.076, 0.15, 1
        ], locations: [0, 1], count: 2)!
        ctx.drawLinearGradient(sea, start: CGPoint(x: 220, y: 940), end: CGPoint(x: 700, y: 90),
                               options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        ctx.setLineCap(.round)
        ctx.setLineJoin(.round)
        ctx.setLineWidth(size < 64 ? 66 : 51)
        ctx.setStrokeColor(CGColor(gray: 1, alpha: 0.98))
        ctx.move(to: CGPoint(x: 366, y: 345))
        ctx.addCurve(to: CGPoint(x: 235, y: 473), control1: CGPoint(x: 280, y: 345), control2: CGPoint(x: 235, y: 400))
        ctx.addLine(to: CGPoint(x: 235, y: 625))
        ctx.addCurve(to: CGPoint(x: 371, y: 756), control1: CGPoint(x: 235, y: 700), control2: CGPoint(x: 286, y: 756))
        ctx.addLine(to: CGPoint(x: 653, y: 756))
        ctx.addCurve(to: CGPoint(x: 789, y: 625), control1: CGPoint(x: 738, y: 756), control2: CGPoint(x: 789, y: 700))
        ctx.addLine(to: CGPoint(x: 789, y: 473))
        ctx.addCurve(to: CGPoint(x: 653, y: 345), control1: CGPoint(x: 789, y: 400), control2: CGPoint(x: 738, y: 345))
        ctx.addLine(to: CGPoint(x: 511, y: 345))
        ctx.addLine(to: CGPoint(x: 366, y: 247))
        ctx.closePath()
        ctx.strokePath()
        ctx.setLineWidth(size < 64 ? 72 : 66)
        ctx.setStrokeColor(red: 0.31, green: 0.92, blue: 0.76, alpha: 1)
        for n in 0..<3 {
            ctx.move(to: CGPoint(x: 388 + 124*n, y: 469))
            ctx.addLine(to: CGPoint(x: 388 + 124*n, y: 506 + 64*n))
            ctx.strokePath()
        }
        let file = directory.appendingPathComponent("icon_\(pt)x\(pt)\(factor == 2 ? "@2x" : "").png")
        let output = CGImageDestinationCreateWithURL(file as CFURL, "public.png" as CFString, 1, nil)!
        CGImageDestinationAddImage(output, ctx.makeImage()!, nil)
        if !CGImageDestinationFinalize(output) { exit(1) }
    }
}
