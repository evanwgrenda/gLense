import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

// Usage:
//   glense-input check-permission [--prompt]
//   glense-input click <x> <y> [left|right] [1|2]
//   glense-input type <base64-utf8-text>
//   glense-input key <keyName> [cmd,shift,alt,ctrl]
//   glense-input scroll <x> <y> <deltaY> [deltaX]
//   glense-input find-ui <query> <displayX> <displayY> <displayW> <displayH>

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: glense-input <check-permission|click|type|key|scroll|find-ui> ...\n", stderr)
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
        case "find-ui":
    guard args.count >= 7,
          let dx = Double(args[3]),
          let dy = Double(args[4]),
          let dw = Double(args[5]),
          let dh = Double(args[6]) else {
        fputs("Usage: glense-input find-ui <query> <displayX> <displayY> <displayW> <displayH>\n", stderr)
        exit(2)
    }
    findUiElement(query: args[2], displayX: dx, displayY: dy, displayW: dw, displayH: dh)

default:
            break
        }
    }
    return flags
}

// MARK: - Tier-1 Native AXUIElement Fast Lookup

func printJson(_ dict: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: dict, options: []),
       let str = String(data: data, encoding: .utf8) {
        print(str)
    } else {
        print("{\"found\":false,\"latencyMs\":0}")
    }
}

func normalizeText(_ raw: String) -> String {
    let lower = raw.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
    let collapsed = lower.replacingOccurrences(
        of: "\\s+",
        with: " ",
        options: .regularExpression
    )
    return collapsed
}

func stripUiSuffixes(_ q: String) -> String {
    let suffixes = [
        " button", " btn", " link", " tab", " icon", " menu", " item",
        " field", " input", " box", " checkbox", " toggle", " switch"
    ]
    var out = q
    for s in suffixes {
        if out.hasSuffix(s) && out.count > s.count + 1 {
            out = String(out.dropLast(s.count)).trimmingCharacters(in: .whitespaces)
        }
    }
    return out
}

func tokenize(_ text: String) -> [String] {
    let parts = text.components(separatedBy: CharacterSet.alphanumerics.inverted)
    return parts.filter { !$0.isEmpty }
}

func scoreCandidate(_ rawCandidate: String, queryNorm: String, queryStripped: String, queryTokens: [String]) -> Double {
    let cand = normalizeText(rawCandidate)
    if cand.isEmpty || cand.count > 180 { return 0.0 }

    var best = 0.0
    let queries = queryStripped != queryNorm && !queryStripped.isEmpty
        ? [queryNorm, queryStripped]
        : [queryNorm]

    for q in queries {
        if q.isEmpty { continue }
        if cand == q {
            return 1.0
        }
        let lenRatio = Double(min(q.count, cand.count)) / Double(max(q.count, cand.count))
        if q.count >= 3 && cand.hasPrefix(q) {
            let s = 0.84 + 0.12 * lenRatio
            if s > best { best = s }
        } else if q.count >= 3 && (" \(cand) ").contains(" \(q) ") {
            let s = 0.80 + 0.12 * lenRatio
            if s > best { best = s }
        } else if q.count >= 4 && cand.contains(q) {
            let s = 0.74 + 0.10 * lenRatio
            if s > best { best = s }
        }
    }

    if !queryTokens.isEmpty {
        let candTokens = Set(tokenize(cand))
        if !candTokens.isEmpty {
            var matched = 0
            for qt in queryTokens {
                if candTokens.contains(qt) {
                    matched += 1
                }
            }
            let recall = Double(matched) / Double(queryTokens.count)
            let precision = Double(matched) / Double(candTokens.count)
            if recall >= 1.0 {
                let s = 0.74 + 0.18 * precision
                if s > best { best = s }
            } else if queryTokens.count >= 2 && recall >= 0.75 {
                let s = 0.58 * recall + 0.18 * precision
                if s > best { best = s }
            }
        }
    }

    return best
}

func extractAXPoint(_ value: AnyObject?) -> CGPoint? {
    guard let val = value, CFGetTypeID(val) == AXValueGetTypeID() else { return nil }
    let axVal = val as! AXValue
    guard AXValueGetType(axVal) == .cgPoint else { return nil }
    var pt = CGPoint.zero
    return AXValueGetValue(axVal, .cgPoint, &pt) ? pt : nil
}

func extractAXSize(_ value: AnyObject?) -> CGSize? {
    guard let val = value, CFGetTypeID(val) == AXValueGetTypeID() else { return nil }
    let axVal = val as! AXValue
    guard AXValueGetType(axVal) == .cgSize else { return nil }
    var sz = CGSize.zero
    return AXValueGetValue(axVal, .cgSize, &sz) ? sz : nil
}

func isSelfOrSystemApp(name: String, bundleId: String?) -> Bool {
    let lowerName = name.lowercased()
    let lowerBundle = (bundleId ?? "").lowercased()
    if lowerName == "electron" || lowerName == "glense" { return true }
    if lowerBundle.contains("electron") || lowerBundle.contains("glense") { return true }
    if lowerName == "window server" || lowerName == "dock" || lowerName == "control center" { return true }
    return false
}

func resolveTargetPids(displayRect: CGRect) -> [pid_t] {
    if let front = NSWorkspace.shared.frontmostApplication {
        let name = front.localizedName ?? ""
        if !isSelfOrSystemApp(name: name, bundleId: front.bundleIdentifier) {
            return [front.processIdentifier]
        }
    }

    var pids: [pid_t] = []
    var seen = Set<pid_t>()

    // Fallback: when gLense/Electron is frontmost, inspect top-most normal-layer window on target display
    if let windowInfo = CGWindowListCopyWindowInfo(
        [.optionOnScreenOnly, .excludeDesktopElements],
        kCGNullWindowID
    ) as? [[String: Any]] {
        for info in windowInfo {
            let layer = (info[kCGWindowLayer as String] as? Int) ?? 0
            if layer != 0 { continue }
            guard let pidNum = info[kCGWindowOwnerPID as String] as? Int32 else { continue }
            let pid = pid_t(pidNum)
            if seen.contains(pid) { continue }
            let ownerName = (info[kCGWindowOwnerName as String] as? String) ?? ""
            if isSelfOrSystemApp(name: ownerName, bundleId: nil) { continue }
            if let boundsDict = info[kCGWindowBounds as String] as? NSDictionary,
               let rect = CGRect(dictionaryRepresentation: boundsDict),
               rect.width >= 60 && rect.height >= 40 && rect.intersects(displayRect) {
                pids.append(pid)
                seen.insert(pid)
                if pids.count >= 2 { break }
            }
        }
    }

    return pids
}

func findUiElement(query: String, displayX: Double, displayY: Double, displayW: Double, displayH: Double) {
    let startNs = DispatchTime.now().uptimeNanoseconds
    let deadlineNs = startNs + 120_000_000 // strict 120ms deadline
    let maxNodes = 600

    let queryNorm = normalizeText(query)
    let queryStripped = stripUiSuffixes(queryNorm)
    let queryTokens = tokenize(queryStripped.isEmpty ? queryNorm : queryStripped)

    if queryNorm.isEmpty || displayW <= 0 || displayH <= 0 {
        let ms = Int((DispatchTime.now().uptimeNanoseconds - startNs) / 1_000_000)
        printJson(["found": false, "latencyMs": ms])
        return
    }

    let displayRect = CGRect(x: displayX, y: displayY, width: displayW, height: displayH)
    let targetPids = resolveTargetPids(displayRect: displayRect)
    if targetPids.isEmpty {
        let ms = Int((DispatchTime.now().uptimeNanoseconds - startNs) / 1_000_000)
        printJson(["found": false, "latencyMs": ms])
        return
    }

    let interactiveRoles: Set<String> = [
        "AXButton", "AXLink", "AXMenuItem", "AXMenuBarItem", "AXPopUpButton",
        "AXRadioButton", "AXCheckBox", "AXTab", "AXTabButton", "AXTextField",
        "AXTextArea", "AXSearchField", "AXComboBox", "AXDisclosureTriangle",
        "AXSegmentedControl", "AXToolbarButton", "AXMenuButton"
    ]
    let scorableRoles: Set<String> = interactiveRoles.union([
        "AXStaticText", "AXHeading", "AXCell", "AXRow", "AXGroup", "AXImage"
    ])

    let fastAttrKeys: [CFString] = [
        kAXRoleAttribute as CFString,
        kAXTitleAttribute as CFString,
        kAXDescriptionAttribute as CFString,
        kAXChildrenAttribute as CFString,
        kAXSubroleAttribute as CFString
    ]
    let cfFastAttrArray = fastAttrKeys as CFArray

    let geomAttrKeys: [CFString] = [
        kAXPositionAttribute as CFString,
        kAXSizeAttribute as CFString
    ]
    let cfGeomAttrArray = geomAttrKeys as CFArray

    struct Match {
        var score: Double
        var rect: CGRect
        var title: String
        var role: String
    }

    var bestMatch: Match? = nil
    var visitedCount = 0

    for pid in targetPids {
        if DispatchTime.now().uptimeNanoseconds >= deadlineNs || visitedCount >= maxNodes {
            break
        }

        let appEl = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(appEl, 0.06)

        var queue: [AXUIElement] = []
        var rootCandidates: [AXUIElement] = []

        var focusedRef: CFTypeRef?
        if AXUIElementCopyAttributeValue(appEl, kAXFocusedWindowAttribute as CFString, &focusedRef) == .success,
           let focused = focusedRef {
            rootCandidates.append(focused as! AXUIElement)
        } else {
            var mainRef: CFTypeRef?
            if AXUIElementCopyAttributeValue(appEl, kAXMainWindowAttribute as CFString, &mainRef) == .success,
               let mainWin = mainRef {
                rootCandidates.append(mainWin as! AXUIElement)
            } else {
                var windowsRef: CFTypeRef?
                if AXUIElementCopyAttributeValue(appEl, kAXWindowsAttribute as CFString, &windowsRef) == .success,
                   let wins = windowsRef as? [AXUIElement],
                   let firstWin = wins.first {
                    rootCandidates.append(firstWin)
                }
            }
        }
        var menuBarRef: CFTypeRef?
        if AXUIElementCopyAttributeValue(appEl, kAXMenuBarAttribute as CFString, &menuBarRef) == .success,
           let mb = menuBarRef {
            rootCandidates.append(mb as! AXUIElement)
        }

        queue.append(contentsOf: rootCandidates)
        var head = 0

        while head < queue.count && visitedCount < maxNodes {
            if (visitedCount & 15) == 0 && DispatchTime.now().uptimeNanoseconds >= deadlineNs {
                break
            }
            let el = queue[head]
            head += 1
            visitedCount += 1

            var valuesRef: CFArray?
            let err = AXUIElementCopyMultipleAttributeValues(el, cfFastAttrArray, [], &valuesRef)
            if err != .success { continue }
            guard let values = valuesRef as? [AnyObject], values.count == fastAttrKeys.count else { continue }

            let role = (values[0] as? String) ?? ""

            if scorableRoles.contains(role) {
                var labels: [String] = []
                if let t = values[1] as? String {
                    let trimmed = t.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !trimmed.isEmpty { labels.append(trimmed) }
                }
                if let d = values[2] as? String {
                    let trimmed = d.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !trimmed.isEmpty { labels.append(trimmed) }
                }
                if labels.isEmpty, let subrole = values[4] as? String {
                    switch subrole {
                    case "AXCloseButton": labels.append("close")
                    case "AXMinimizeButton": labels.append("minimize")
                    case "AXFullScreenButton": labels.append("full screen")
                    case "AXZoomButton": labels.append("zoom")
                    default: break
                    }
                }

                if !labels.isEmpty {
                    var localBest = 0.0
                    var matchedLabel = ""
                    for lbl in labels {
                        let s = scoreCandidate(lbl, queryNorm: queryNorm, queryStripped: queryStripped, queryTokens: queryTokens)
                        if s > localBest {
                            localBest = s
                            matchedLabel = lbl
                        }
                    }

                    if localBest > 0.0 {
                        let isInteractive = interactiveRoles.contains(role)
                        let finalScore = min(1.0, localBest + (isInteractive ? 0.08 : 0.0))
                        if finalScore >= 0.78 && (bestMatch == nil || finalScore > bestMatch!.score) {
                            // Lazy geometry fetch ONLY for high-confidence candidate matches!
                            var geomRef: CFArray?
                            if AXUIElementCopyMultipleAttributeValues(el, cfGeomAttrArray, [], &geomRef) == .success,
                               let geomVals = geomRef as? [AnyObject], geomVals.count == 2,
                               let pos = extractAXPoint(geomVals[0]),
                               let size = extractAXSize(geomVals[1]),
                               size.width >= 4 && size.height >= 4,
                               size.width <= displayW * 0.9 && size.height <= displayH * 0.6 {
                                let r = CGRect(origin: pos, size: size)
                                let center = CGPoint(x: r.midX, y: r.midY)
                                if displayRect.contains(center) {
                                    bestMatch = Match(score: finalScore, rect: r, title: matchedLabel, role: role)
                                    if isInteractive && localBest >= 0.99 {
                                        break
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Do not descend into closed menu bar dropdowns (AXMenuBarItem -> AXMenu)
            if role == "AXMenuBarItem" {
                continue
            }

            // Enqueue children
            let children = (values[3] as? [AXUIElement]) ?? []

            if !children.isEmpty && queue.count < maxNodes * 2 {
                let remaining = (maxNodes * 2) - queue.count
                if children.count <= remaining {
                    queue.append(contentsOf: children)
                } else {
                    queue.append(contentsOf: children.prefix(remaining))
                }
            }
        }

        if let m = bestMatch, m.score >= 0.99 {
            break
        }
    }

    let latencyMs = Int((DispatchTime.now().uptimeNanoseconds - startNs) / 1_000_000)

    guard let match = bestMatch else {
        printJson(["found": false, "latencyMs": latencyMs])
        return
    }

    func normX(_ px: Double) -> Int {
        let v = ((px - displayX) / displayW) * 1000.0
        return max(0, min(1000, Int(v.rounded())))
    }
    func normY(_ py: Double) -> Int {
        let v = ((py - displayY) / displayH) * 1000.0
        return max(0, min(1000, Int(v.rounded())))
    }

    let nx = normX(Double(match.rect.origin.x))
    let ny = normY(Double(match.rect.origin.y))
    let nw = max(1, min(1000, Int(((Double(match.rect.size.width) / displayW) * 1000.0).rounded())))
    let nh = max(1, min(1000, Int(((Double(match.rect.size.height) / displayH) * 1000.0).rounded())))
    let cx = normX(Double(match.rect.midX))
    let cy = normY(Double(match.rect.midY))

    printJson([
        "found": true,
        "cx": cx,
        "cy": cy,
        "x": nx,
        "y": ny,
        "w": nw,
        "h": nh,
        "title": match.title,
        "role": match.role,
        "score": (match.score * 1000.0).rounded() / 1000.0,
        "latencyMs": latencyMs
    ])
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

case "find-ui":
    guard args.count >= 7,
          let dx = Double(args[3]),
          let dy = Double(args[4]),
          let dw = Double(args[5]),
          let dh = Double(args[6]) else {
        fputs("Usage: glense-input find-ui <query> <displayX> <displayY> <displayW> <displayH>\n", stderr)
        exit(2)
    }
    findUiElement(query: args[2], displayX: dx, displayY: dy, displayW: dw, displayH: dh)

default:
    fputs("Unknown command: \(cmd)\n", stderr)
    exit(2)
}
