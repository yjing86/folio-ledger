// macOS 14+. A short-lived helper with no network, raw database access or file exports.
import Foundation
import EventKit
import CryptoKit

private func finish(_ data: [String: Any]) -> Never {
    guard let encoded = try? JSONSerialization.data(withJSONObject: data) else { exit(1) }
    FileHandle.standardOutput.write(encoded)
    exit(0)
}
private func stop(_ status: String) -> Never { finish(["status": status]) }
private func hash(_ s: String) -> String {
    SHA256.hash(data: Data(s.utf8)).prefix(16).map { String(format:"%02x", $0) }.joined()
}
private let store = EKEventStore()
private let action = CommandLine.arguments.dropFirst().first ?? "status"
private let iso = ISO8601DateFormatter()
private func due(_ r: EKReminder) -> String {
    guard var parts = r.dueDateComponents, let y = parts.year, let m = parts.month, let d = parts.day else { return "" }
    if parts.hour == nil { return String(format:"%04d-%02d-%02d", y,m,d) }
    let zone = parts.timeZone ?? r.timeZone ?? .current
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    parts.timeZone = zone
    guard let date = calendar.date(from: parts) else { return "" }
    return iso.string(from: date)
}
private func version(_ r: EKReminder) -> String {
    let modified = String(r.lastModifiedDate?.timeIntervalSince1970 ?? 0)
    return hash([r.calendarItemIdentifier, r.calendar.calendarIdentifier, r.title ?? "", due(r),
                 String(r.priority), modified, String(r.isCompleted)].joined(separator:"\u{1F}"))
}
private func input() -> [String: String] {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard data.count <= 8192, let values = try? JSONDecoder().decode([String:String].self, from:data) else { stop("invalid") }
    return values
}
private func project(_ r: EKReminder) -> [String: Any] {
    ["id":hash(r.calendarItemIdentifier), "version":version(r),
     "title":String((r.title ?? "").prefix(480)), "list":String(r.calendar.title.prefix(100)),
     "due":due(r), "priority":r.priority, "recurring":r.hasRecurrenceRules,
     "writable":r.calendar.allowsContentModifications]
}
private func create(_ rows: [EKReminder]) -> Never {
    let data = input()
    guard data.count == 2, let title = data["title"]?.trimmingCharacters(in:.whitespacesAndNewlines),
          !title.isEmpty, title.count <= 300, let deadline = data["due"],
          let list = store.defaultCalendarForNewReminders(), list.allowsContentModifications
    else { stop("invalid") }
    let item = EKReminder(eventStore:store)
    item.title = title
    item.calendar = list
    var calendar = Calendar(identifier:.gregorian)
    calendar.timeZone = .current
    if !deadline.isEmpty {
        if deadline.count == 10 {
            let split = deadline.split(separator:"-").compactMap { Int($0) }
            guard split.count == 3 else { stop("invalid") }
            let parts = DateComponents(calendar:calendar, year:split[0], month:split[1], day:split[2])
            guard parts.isValidDate else { stop("invalid") }
            item.dueDateComponents = parts
        } else {
            guard let moment = iso.date(from:deadline), moment > Date() else { stop("invalid") }
            var parts = calendar.dateComponents([.year,.month,.day,.hour,.minute,.second], from:moment)
            parts.calendar = calendar
            parts.timeZone = calendar.timeZone
            item.dueDateComponents = parts
            item.addAlarm(EKAlarm(absoluteDate:moment))
        }
    }
    guard due(item) == deadline else { stop("invalid") }
    if rows.contains(where: { $0.title == title && due($0) == deadline }) { stop("duplicate") }
    do {
        try store.save(item,commit:true)
        guard let saved = store.calendarItem(withIdentifier:item.calendarItemIdentifier) as? EKReminder,
              saved.title == title, due(saved) == deadline else { stop("verify") }
        finish(["status":"ok","item":project(saved)])
    } catch { stop("failed") }
}
private func ready() {
    if action == "status" { stop("ok") }
    let criteria = store.predicateForIncompleteReminders(withDueDateStarting:nil, ending:nil, calendars:nil)
    store.fetchReminders(matching:criteria) { records in
        guard let records = records else { stop("unavailable") }
        let items = records.filter { !$0.isCompleted }
        switch action {
        case "authorize", "probe":
            finish(["status":"ok", "lists":store.calendars(for:.reminder).count, "open":items.count,
                    "timed":items.filter { due($0).count > 10 }.count, "allDay":items.filter { due($0).count == 10 }.count])
        case "list":
            finish(["status":"ok", "items":items.map(project)])
        case "create":
            create(items)
        case "complete":
            let data = input()
            guard data.count == 2, let key = data["id"], let expected = data["version"],
                  let item = items.first(where:{hash($0.calendarItemIdentifier)==key}),
                  item.calendar.allowsContentModifications, version(item)==expected else { stop("conflict") }
            item.isCompleted = true
            do {
                try store.save(item, commit:true)
                guard let saved = store.calendarItem(withIdentifier:item.calendarItemIdentifier) as? EKReminder,
                      saved.isCompleted else { stop("verify") }
                stop("ok")
            } catch { stop("failed") }
        default: stop("invalid")
        }
    }
}
switch EKEventStore.authorizationStatus(for:.reminder) {
case .fullAccess: ready()
case .notDetermined:
    if action != "authorize" { stop("setup") }
    store.requestFullAccessToReminders { ok, _ in
        guard ok else { stop("denied") }
        ready()
    }
default: stop("denied")
}
DispatchQueue.global().asyncAfter(deadline: .now() + (action == "authorize" ? 140 : 25)) { stop("timeout") }
dispatchMain()
