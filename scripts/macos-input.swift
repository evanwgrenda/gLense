import ApplicationServices
import CoreGraphics
import Foundation

// Usage:
//   glense-input check-permission [--prompt]
//   glense-input click <x> <y> [left|right] [1|2]
//   glense-input type <base64-utf8-text>
//   glense-input key <keyName> [cmd,shift,alt,ctrl]
//   glense-input scroll <x> <y> <deltaY> [deltaX]

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: glense-input <check-permission|click|type|key|scroll> ...\n", stderr)
    exit(2)
}

let cmd = args[1]

func ensureAccessibility(prompt: Bool) -> Bool {
    let key = kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
    let options = [key: prompt] as CFDictionary
    return AXIsProcessTrustedWithOptions(options)
}

if cmd == "check-permission" {
    let prompt = args.contains("--prompt")
    let trusted = ensureAccessibility(prompt: prompt)
    print(trusted ? "TRUSTED" : "NOT_TRUSTED")
    exit(0)
}

if !ensureAccessibility(prompt: false) {
    fputs("ACCESSIBILITY_DENIED: Grant Accessibility permission to Electron/Terminal in System Settings > Privacy & Security > Accessibility.\n", stderr)
    exit(3)
}

func postMouseClick(x: Double, y: Double, button: String, clicks: Int) {
    let point = CGPoint(x: x, y: y)
    let isRight = button == "right"
    let mouseButton: CGMouseButton = isRight ? .right : .left
    let downType: CGEventType = isRight ? .rightMouseDown : .leftMouseDown
    let upType: CGEventType = isRight ? .rightMouseUp : .leftMouseUp

    if let move = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left) {
        move.post(tap: .cghidEventTap)
    }
    usleep(18_000)

    for clickIndex in 1...max(1, min(clicks, 3)) {
        if let down = CGEvent(mouseEventSource: nil, mouseType: downType, mouseCursorPosition: point, mouseButton: mouseButton) {
            down.setIntegerValueField(.mouseEventClickState, value: Int64(clickIndex))
            down.post(tap: .cghidEventTap)
        }
        usleep(18_000)
        if let up = CGEvent(mouseEventSource: nil, mouseType: upType, mouseCursorPosition: point, mouseButton: mouseButton) {
            up.setIntegerValueField(.mouseEventClickState, value: Int64(clickIndex))
            up.post(tap: .cghidEventTap)
        }
        if clickIndex < clicks {
            usleep(35_000)
        }
    }
}

func postUnicodeText(_ text: String) {
    let utf16 = Array(text.utf16)
    let chunkSize = 20
    var idx = 0
    while idx < utf16.count {
        let end = min(idx + chunkSize, utf16.count)
        let slice = Array(utf16[idx..<end])
        if let down = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true),
           let up = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false) {
            down.keyboardSetUnicodeString(stringLength: slice.count, unicodeString: slice)
            up.keyboardSetUnicodeString(stringLength: slice.count, unicodeString: slice)
            down.post(tap: .cghidEventTap)
            usleep(6_000)
            up.post(tap: .cghidEventTap)
            usleep(6_000)
        }
        idx = end
    }
}

func keyCodeFor(_ raw: String) -> CGKeyCode? {
    let map: [String: CGKeyCode] = [
        "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9,
        "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17,
        "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25,
        "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33,
        "i": 34, "p": 35, "enter": 36, "return": 36, "l": 37, "j": 38, "'": 39,
        "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47,
        "tab": 48, "space": 49, "`": 50, "backspace": 51, "delete": 51,
        "esc": 53, "escape": 53,
        "forwarddelete": 117,
        "left": 123, "arrowleft": 123,
        "right": 124, "arrowright": 124,
        "down": 125, "arrowdown": 125,
        "up": 126, "arrowup": 126,
        "home": 115, "end": 119, "pageup": 116, "pagedown": 121
    ]
    return map[raw.lowercased()]
}

func modifierFlagsFor(_ list: String) -> CGEventFlags {
    var flags: CGEventFlags = []
    for item in list.split(separator: ",").map({ $0.trimmingCharacters(in: .whitespaces).lowercased() }) {
        switch item {
        case "cmd", "command", "meta", "super":
            flags.insert(.maskCommand)
        case "shift":
            flags.insert(.maskShift)
        case "alt", "opt", "option":
            flags.insert(.maskAlternate)
        case "ctrl", "control":
            flags.insert(.maskControl)
        default:
            break
        }
    }
    return flags
}

switch cmd {
case "click":
    guard args.count >= 4, let x = Double(args[2]), let y = Double(args[3]) else {
        fputs("Invalid click args\n", stderr)
        exit(2)
    }
    let button = args.count >= 5 ? args[4].lowercased() : "left"
    let clicks = args.count >= 6 ? (Int(args[5]) ?? 1) : 1
    postMouseClick(x: x, y: y, button: button, clicks: clicks)
    print("OK")

case "type":
    guard args.count >= 3,
          let data = Data(base64Encoded: args[2]),
          let text = String(data: data, encoding: .utf8) else {
        fputs("Invalid base64 text\n", stderr)
        exit(2)
    }
    postUnicodeText(text)
    print("OK")

case "key":
    guard args.count >= 3, let code = keyCodeFor(args[2]) else {
        fputs("Unsupported key: \(args.count >= 3 ? args[2] : "")\n", stderr)
        exit(2)
    }
    let mods = args.count >= 4 ? modifierFlagsFor(args[3]) : []
    if let down = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: true),
       let up = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: false) {
        if !mods.isEmpty {
            down.flags = mods
            up.flags = mods
        }
        down.post(tap: .cghidEventTap)
        usleep(16_000)
        up.post(tap: .cghidEventTap)
    }
    print("OK")

case "scroll":
    guard args.count >= 5,
          let x = Double(args[2]),
          let y = Double(args[3]),
          let dy = Int32(args[4]) else {
        fputs("Invalid scroll args\n", stderr)
        exit(2)
    }
    let dx: Int32 = args.count >= 6 ? (Int32(args[5]) ?? 0) : 0
    let point = CGPoint(x: x, y: y)
    if let move = CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: .left) {
        move.post(tap: .cghidEventTap)
    }
    usleep(15_000)
    if let scroll = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0) {
        scroll.post(tap: .cghidEventTap)
    }
    print("OK")

default:
    fputs("Unknown command: \(cmd)\n", stderr)
    exit(2)
}
