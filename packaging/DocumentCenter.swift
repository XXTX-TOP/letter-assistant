#if compiler(>=6.2)
import AppKit
import SwiftUI
import UniformTypeIdentifiers

// MARK: - Snapshot. IDs are opaque routing tokens, never paths or translated labels.

struct DocumentCenterIndex {
    enum Section: String, CaseIterable {
        case recent, history, favorites, all

        var icon: String {
            switch self {
            case .recent: "clock"
            case .history: "clock.arrow.circlepath"
            case .favorites: "star"
            case .all: "doc.on.doc"
            }
        }

        var empty: String {
            switch self {
            case .recent: "emptyRecent"
            case .history: "emptyHistory"
            case .favorites: "emptyFavorites"
            case .all: "emptyAll"
            }
        }
    }

    enum Order: String, CaseIterable { case byAccessed, byModified, byTitle }
    enum Period: String, CaseIterable {
        case any, today, week, month

        func range(_ now: Date, calendar: Calendar) -> Range<Date>? {
            guard self != .any else { return nil }
            let today = calendar.startOfDay(for: now)
            let days = self == .today ? 1 : self == .week ? 7 : 30
            guard let first = calendar.date(byAdding: .day, value: 1 - days, to: today),
                  let end = calendar.date(byAdding: .day, value: 1, to: today) else { return nil }
            return first..<end
        }
    }

    struct Query: Equatable {
        var text = "", project = "", kind = "", format = ""
        var period = Period.any
        var order = Order.byAccessed
        var filtered: Bool { !project.isEmpty || !kind.isEmpty || !format.isEmpty || period != .any }
        var searching: Bool { !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    struct Row: Identifiable, Equatable {
        struct CoverKey: Hashable {
            let id, version: String
        }
        var coverKey: CoverKey? {
            missing || version.isEmpty ? nil : CoverKey(id: id, version: version)
        }
        let id, title, kind, project, format, version: String
        // A filter token, never a stored kind, file name or opening ID.
        static let externalFileKey = "\u{1f}file"
        let kindKey: String
        let modified, accessed: Date?
        let favorite, missing, recordedSave: Bool
        let sourceLabel: String?

        init?(_ value: [String: Any]) {
            guard let id = value["id"] as? String, !id.isEmpty else { return nil }
            self.id = id
            title = value["title"] as? String ?? ""
            kind = value["kind"] as? String ?? ""
            project = value["project"] as? String ?? ""
            format = value["format"] as? String ?? ""
            version = value["version"] as? String ?? ""
            favorite = value["favorite"] as? Bool == true
            missing = value["missing"] as? Bool == true
            recordedSave = value["accessOrigin"] as? String == "saved"
            let source = value["source"] as? String
            kindKey = source == "external" && kind == "文件" ? Self.externalFileKey : kind
            let pinned = value["pinned"] as? Bool == true
            if source == "recovery" || (source == "photo" && !pinned) { sourceLabel = "recovery" }
            else if pinned { sourceLabel = "manual" }
            else { sourceLabel = source == "shelf" ? "version" : nil }
            func timestamp(_ key: String) -> Date? {
                guard let n = value[key] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
                      n.doubleValue > 0, n.doubleValue < 253_402_300_800_000 else { return nil }
                return Date(timeIntervalSince1970: n.doubleValue / 1000)
            }
            modified = timestamp("modified")
            accessed = timestamp("accessed")
        }

        func displayedDate(_ order: Order) -> (key: String, value: Date?) {
            if order == .byModified, let modified { return ("modified", modified) }
            if let accessed { return (recordedSave ? "savedAt" : "accessed", accessed) }
            if let modified { return ("modified", modified) }
            return ("unknownTime", nil)
        }
    }

    struct Template: Identifiable, Equatable {
        let id, label, group: String

        init?(_ value: [String: Any]) {
            guard let id = value["id"] as? String, !id.isEmpty,
                  let label = value["label"] as? String, !label.isEmpty else { return nil }
            self.id = id
            self.label = label
            group = value["group"] as? String ?? ""
        }
    }

    let locale: Locale
    let rows: [Row]
    let byID: [String: Row]
    let templates: [Template]
    private let kindLabels: [String:String]
    func kindName(_ id: String) -> String { kindLabels[id] ?? id }
    let projects, kinds, formats, groups: [String]
    let historyCount, favoriteCount: Int

    init(_ payload: [String: Any] = [:]) {
        let locale = Locale(identifier: payload["ui"] as? String ?? "zh-Hans-CN")
        self.locale = locale
        var ids = Set<String>()
        let rows = (payload["rows"] as? [[String: Any]] ?? []).compactMap(Row.init)
            .filter { ids.insert($0.id).inserted }
            .sorted {
                if $0.accessed != $1.accessed { return ($0.accessed ?? .distantPast) > ($1.accessed ?? .distantPast) }
                if $0.modified != $1.modified { return ($0.modified ?? .distantPast) > ($1.modified ?? .distantPast) }
                return $0.id < $1.id
            }
        self.rows = rows
        byID = Dictionary(uniqueKeysWithValues: rows.map { ($0.id, $0) })
        historyCount = rows.prefix { $0.accessed != nil }.count
        favoriteCount = rows.lazy.filter(\.favorite).count
        ids.removeAll()
        let templates = (payload["templates"] as? [[String: Any]] ?? []).compactMap(Template.init)
            .filter { ids.insert($0.id).inserted }
        self.templates = templates
        var translated = [String:String]()
        for template in templates where template.id != template.label { translated[template.id] = template.label }
        if rows.contains(where: { $0.kindKey == Row.externalFileKey }) {
            translated[Row.externalFileKey] = (payload["strings"] as? [String:String])?["fileKind"] ?? "文件"
        }
        kindLabels = translated
        func choices(_ values: [String]) -> [String] {
            Set(values).filter { !$0.isEmpty }.sorted {
                let cmp = $0.compare($1, options: [.numeric, .caseInsensitive], locale: locale)
                return cmp == .orderedSame ? $0 < $1 : cmp == .orderedAscending
            }
        }
        projects = choices(rows.map(\.project))
        let idsByKind = choices(rows.map(\.kindKey))
        kinds = translated.isEmpty ? idsByKind : idsByKind.sorted {
            let result = (translated[$0] ?? $0).compare(translated[$1] ?? $1, options: [.numeric, .caseInsensitive], locale: locale)
            return result == .orderedSame ? $0 < $1 : result == .orderedAscending
        }
        formats = choices(rows.map(\.format))
        groups = choices(templates.map(\.group))
    }

    func count(_ section: Section) -> Int {
        switch section {
        case .recent: min(12, historyCount)
        case .history: historyCount
        case .favorites: favoriteCount
        case .all: rows.count
        }
    }

    private func contains(_ text: String, _ term: String) -> Bool {
        text.range(of: term, options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: locale) != nil
    }

    func documents(_ section: Section, _ query: Query, now: Date = Date(), calendar: Calendar = .current) -> [Row] {
        // Always establish recency membership before searching or re-sorting.
        let limit = section == .favorites ? rows.count : count(section)
        let term = query.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let range = query.period.range(now, calendar: calendar)
        var result = rows.prefix(limit).filter { row in
            if section == .favorites && !row.favorite { return false }
            if !query.project.isEmpty && row.project != query.project { return false }
            if !query.kind.isEmpty && row.kindKey != query.kind { return false }
            if !query.format.isEmpty && row.format != query.format { return false }
            if let range {
                guard let date = row.accessed ?? row.modified, range.contains(date) else { return false }
            }
            return term.isEmpty || contains(row.title, term) || contains(row.project, term) ||
                contains(row.kind, term) || contains(row.format, term) ||
                (kindLabels[row.kindKey].map { contains($0, term) } ?? false)
        }
        switch query.order {
        case .byAccessed: break
        case .byModified: result.sort { ($0.modified ?? .distantPast) > ($1.modified ?? .distantPast) }
        case .byTitle:
            result.sort {
                $0.title.compare($1.title, options: [.numeric, .caseInsensitive], locale: locale) == .orderedAscending
            }
        }
        return result
    }

    func matchingTemplates(_ text: String, group: String) -> [Template] {
        let term = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return templates.filter {
            (group.isEmpty || group == $0.group) && (term.isEmpty || contains($0.label, term) || contains($0.group, term))
        }
    }
}

// MARK: - Main window integration

@MainActor
final class NativeDocumentCenter {
    let viewController: NSViewController
    private let model: DocumentCenterState
    var didDropFile: (@MainActor (URL) -> Void)? {
        get { model.didDropFile }
        set { model.didDropFile = newValue }
    }

    init(action: @escaping @MainActor (String, String) -> Void,
         thumbnail: @escaping @MainActor (String, String) async -> NSImage?) {
        let state = DocumentCenterState(action: action, thumbnail: thumbnail)
        model = state
        let controller = NSHostingController(rootView: CenterRoot(state: state))
        controller.sizingOptions = []
        viewController = controller
    }

    func update(_ payload: [String: Any]) { model.update(payload) }
    func focus() { model.focus() }
    func focusSearch() { model.focus() }
    func showTemplates() { model.chooseTemplate(true) }
    func openTool(_ id: String) { model.tool(id) }
    func hide() { model.hide() }
}

// Accept only Finder-style file URL data. Avoid text conversion, file
// promises, temporary copies and any access to the file at the drop target.
struct CenterFileDrop: Transferable {
    let url: URL

    init?(_ data: Data) {
        guard data.count <= 16_384, let url = URL(dataRepresentation: data, relativeTo: nil),
              url.isFileURL, url.baseURL == nil, (url.host ?? "").isEmpty || url.host == "localhost",
              url.user == nil, url.password == nil, url.port == nil, url.query == nil, url.fragment == nil,
              !url.hasDirectoryPath, let path = url.path(percentEncoded: true).removingPercentEncoding,
              path == url.path, path.hasPrefix("/"), !path.hasPrefix("//"),
              path.rangeOfCharacter(from: .controlCharacters) == nil,
              !path.split(separator: "/").contains(where: { $0 == "." || $0 == ".." }),
              ["json", "docx", "dotx", "md", "txt", "pdf", "ofd"].contains(url.pathExtension.lowercased())
        else { return nil }
        self.url = url
    }

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(importedContentType: .fileURL) { data in
            guard let file = Self(data) else { throw CocoaError(.fileReadUnsupportedScheme) }
            return file
        }
    }
}

// The loader runs only for on-screen cells. Keep cancelled work in the active
// count until it really exits, even for a non-cooperative thumbnail producer.
@MainActor
final class CenterThumbnails {
    typealias Key = DocumentCenterIndex.Row.CoverKey
    private struct Request {
        let token = UUID()
        let key: Key
        let receive: (NSImage?) -> Void
    }
    private let fetch: @MainActor (String, String) async -> NSImage?
    private var running = [UUID: (key: Key, task: Task<Void, Never>)]()
    private var waiting = [Request]()
    private var eligible: Set<Key>?
    private var images: [(key: Key, image: NSImage, bytes: Int)] = []

    init(_ fetch: @escaping @MainActor (String, String) async -> NSImage?) { self.fetch = fetch }

    func load(_ row: DocumentCenterIndex.Row, visible: Bool = true,
              receive: @escaping (NSImage?) -> Void) -> UUID? {
        guard visible, let key = row.coverKey, eligible?.contains(key) != false else { return nil }
        if let at = images.firstIndex(where: { $0.key == key }) {
            let saved = images.remove(at: at)
            images.append(saved)
            receive(saved.image)
            return nil
        }
        let request = Request(key: key, receive: receive)
        waiting.append(request)
        drain()
        return request.token
    }

    func cancel(_ token: UUID?) {
        guard let token else { return }
        waiting.removeAll { $0.token == token }
        running[token]?.task.cancel()
    }

    func cancelAll() {
        waiting.removeAll()
        for item in running.values { item.task.cancel() }
    }

    // A filter may retire a cell before SwiftUI delivers its disappearance.
    // Keep surviving jobs alive, including across favorite / language changes.
    func display(_ rows: [DocumentCenterIndex.Row]) {
        let allowed = Set(rows.compactMap(\.coverKey))
        eligible = allowed
        waiting.removeAll { !allowed.contains($0.key) }
        for item in running.values where !allowed.contains(item.key) { item.task.cancel() }
    }

    func prune(_ index: DocumentCenterIndex) {
        images.removeAll { index.byID[$0.key.id]?.coverKey != $0.key }
    }

    func clearImages() { images.removeAll() }

    private func remember(_ image: NSImage, for key: Key) {
        // Local draft covers only. Each "x-" file must go through the host's
        // own grant recheck and separately bounded external preview cache.
        let limit = 4 * 1_048_576
        guard key.id.hasPrefix("r-") || key.id.hasPrefix("s-") || key.id.hasPrefix("p-"),
              image.representations.count == 1, let bitmap = image.representations.first as? NSBitmapImageRep,
              !bitmap.isPlanar, (1...360).contains(bitmap.pixelsWide), (1...360).contains(bitmap.pixelsHigh),
              bitmap.bytesPerRow > 0, bitmap.bytesPerRow <= limit / bitmap.pixelsHigh else { return }
        let bytes = max(bitmap.pixelsWide * 4, bitmap.bytesPerRow) * bitmap.pixelsHigh
        images.removeAll { $0.key.id == key.id }
        images.append((key, image, bytes))
        while images.count > 12 || images.reduce(0, { $0 + $1.bytes }) > limit {
            images.removeFirst()
        }
    }

    private func drain() {
        while running.count < 3 && !waiting.isEmpty {
            let item = waiting.removeFirst()
            let task = Task { @MainActor [weak self, fetch] in
                let image = Task.isCancelled ? nil : await fetch(item.key.id, item.key.version)
                if !Task.isCancelled, let self, self.eligible?.contains(item.key) != false {
                    if let image { self.remember(image, for: item.key) }
                    item.receive(image)
                }
                self?.running[item.token] = nil
                self?.drain()
            }
            running[item.token] = (item.key, task)
        }
    }
}

@MainActor @Observable
final class DocumentCenterState {
    static let languages = ["auto", "zh-Hans-CN", "zh-Hant-HK", "zh-Hant-MO", "zh-Hant-TW",
                            "en-GB", "en-US", "en-SG", "pt-MO"]
    static let themes = ["system", "light", "dark"]
    private let send: @MainActor (String, String) -> Void
    let thumbnails: CenterThumbnails
    private(set) var index = DocumentCenterIndex()
    private(set) var results: [DocumentCenterIndex.Row] = []
    private(set) var strings = [String: String]()
    private(set) var notice = ""
    private(set) var language = "auto"
    private(set) var theme = "system"
    private(set) var active = false
    private(set) var busy = false
    private(set) var shown = false
    private(set) var creating = false
    private(set) var focusToken: UInt = 0
    private(set) var revision: UInt = 0
    private(set) var surface: UInt = 0
    private var clearingCovers = false
    var section = DocumentCenterIndex.Section.recent {
        didSet {
            guard section != oldValue else { return }
            if creating { chooseTemplate(false) } else { invalidateCovers() }
            refresh()
        }
    }
    var query = DocumentCenterIndex.Query() {
        didSet { if query != oldValue { refresh() } }
    }
    var templateSearch = ""
    var group = ""
    var selection = ""
    var grid = true
    var didDropFile: (@MainActor (URL) -> Void)?
    var acceptsDrop: Bool { shown && !creating && !busy && didDropFile != nil }

    func drop(_ files: [CenterFileDrop], count: Int, external: Bool) {
        guard acceptsDrop, external, count == 1, files.count == 1 else { return }
        didDropFile?(files[0].url)
    }

    init(action: @escaping @MainActor (String, String) -> Void,
         thumbnail: @escaping @MainActor (String, String) async -> NSImage?) {
        send = action
        thumbnails = CenterThumbnails(thumbnail)
    }

    func update(_ payload: [String: Any]) {
        revision &+= 1
        let previous = index
        index = DocumentCenterIndex(payload)
        thumbnails.prune(index)
        if !selection.isEmpty, previous.byID[selection]?.coverKey != index.byID[selection]?.coverKey {
            selection = ""
        }
        strings = payload["strings"] as? [String: String] ?? [:]
        notice = payload["notice"] as? String ?? ""
        active = payload["active"] as? Bool == true
        busy = payload["busy"] as? Bool == true
        if clearingCovers && !busy {
            clearingCovers = false
            invalidateCovers() // Surviving favourites need a new subscription, even after a failed clear.
        }
        let preferred = payload["language"] as? String ?? ""
        let appearance = payload["theme"] as? String ?? ""
        language = Self.languages.contains(preferred) ? preferred : "auto"
        theme = Self.themes.contains(appearance) ? appearance : "system"
        if !index.groups.contains(group) { group = "" }
        var revised = query
        if previous.locale != index.locale && !revised.kind.isEmpty,
           let source = previous.rows.first(where: { $0.kindKey == revised.kind }),
           let current = index.byID[source.id] {
            revised.kind = current.kindKey
        }
        if !index.projects.contains(revised.project) { revised.project = "" }
        if !index.kinds.contains(revised.kind) { revised.kind = "" }
        if !index.formats.contains(revised.format) { revised.format = "" }
        if revised == query { refresh() } else { query = revised }
    }

    func t(_ key: String) -> String { strings[key] ?? "" }

    func refresh() {
        results = index.documents(section, query)
        thumbnails.display(shown && !creating && !clearingCovers ? results : [])
        if !selection.isEmpty && !results.contains(where: { $0.id == selection }) { selection = "" }
    }

    func reset(includingSearch: Bool = false) {
        query = .init(text: includingSearch ? "" : query.text, order: query.order)
    }

    func focus() {
        if !shown { shown = true; refresh() }
        focusToken &+= 1
    }

    private func invalidateCovers() {
        thumbnails.cancelAll()
        // Even if SwiftUI coalesces hide + show, visible cells must subscribe again.
        surface &+= 1
    }

    func hide() {
        shown = false
        clearingCovers = false
        thumbnails.display([])
        thumbnails.clearImages()
        invalidateCovers()
        creating = false
        templateSearch = ""
        group = ""
    }

    func chooseTemplate(_ enabled: Bool) {
        guard !busy else { return }
        if creating != enabled {
            invalidateCovers()
            creating = enabled
            thumbnails.display(enabled || clearingCovers ? [] : results)
            templateSearch = ""
            group = ""
        }
        focus()
    }

    private func current(_ row: DocumentCenterIndex.Row) -> Bool {
        shown && !creating && !busy && index.byID[row.id] == row && results.contains { $0.id == row.id }
    }

    func select(_ row: DocumentCenterIndex.Row) {
        if current(row) { selection = row.id }
    }

    func open(_ row: DocumentCenterIndex.Row) {
        guard current(row) else { return }
        selection = row.id
        send(row.missing ? "pick" : "open", row.id)
    }

    func favorite(_ row: DocumentCenterIndex.Row) {
        guard current(row) else { return }
        send("favorite", row.id)
    }

    func create(_ template: DocumentCenterIndex.Template? = nil) {
        guard shown, !busy else { return }
        if let template, !creating || !index.matchingTemplates(templateSearch, group: group).contains(template) { return }
        send("create", template?.id ?? "")
    }

    func clearConfirmed(_ token: UInt) {
        guard shown, !busy, !creating, index.historyCount > 0, token == revision else { return }
        // A busy snapshot still contains pre-clear rows. Retire requests now
        // and keep them suspended until the host settles the action.
        clearingCovers = true
        thumbnails.display([])
        thumbnails.clearImages()
        send("clear", "")
    }

    func pick() { if shown && !busy { send("pick", "") } }
    func tool(_ id: String) {
        if shown && !creating && !busy && ["smart","batch","tabs"].contains(id) { send("tool",id) }
    }
    func resume() { if shown && !busy && active { send("resume", "") } }
    func selectLanguage(_ value: String) {
        if shown && !busy && Self.languages.contains(value) && value != language { send("language", value) }
    }
    func selectTheme(_ value: String) {
        if shown && !busy && Self.themes.contains(value) && value != theme { send("theme", value) }
    }
}

// MARK: - Embedded window surface. The parent owns the toolbar and responder chain.

private struct CenterRoot: View {
    let state: DocumentCenterState
    @State private var targeting = false

    private func accepts(_ session: DropSession) -> Bool {
        state.acceptsDrop && session.localSession == nil && session.itemsCount == 1 &&
            session.suggestedOperations.contains(.copy)
    }

    var body: some View {
        if state.shown && !state.strings.isEmpty {
            HStack(spacing: 0) {
                CenterSidebar(state: state)
                Divider()
                CenterContent(state: state)
            }
            .environment(\.locale, state.index.locale)
            .dropDestination(for: CenterFileDrop.self, isEnabled: state.acceptsDrop) { files, session in
                targeting = false
                state.drop(files, count: session.itemsCount, external: session.localSession == nil)
            }
            .dropConfiguration { DropConfiguration(operation: accepts($0) ? .copy : .forbidden) }
            .onDropSessionUpdated { session in
                targeting = (session.phase == .entering || session.phase == .active) && accepts(session)
            }
            .overlay {
                if targeting && state.acceptsDrop {
                    RoundedRectangle(cornerRadius: 13).strokeBorder(Color.accentColor, lineWidth: 3)
                        .padding(4).allowsHitTesting(false).accessibilityHidden(true)
                }
            }
            .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged)) { _ in state.refresh() }
            .onReceive(NotificationCenter.default.publisher(for: .NSSystemTimeZoneDidChange)) { _ in state.refresh() }
        } else {
            Color.clear
        }
    }
}

private struct CenterSidebar: View {
    @Bindable var state: DocumentCenterState
    @Environment(\.accessibilityReduceTransparency) private var solid
    @Environment(\.colorSchemeContrast) private var contrast
    @ScaledMetric private var sidebarWidth: CGFloat = 215
    @State private var settings = false
    @State private var confirm = false
    @State private var clearToken: UInt = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Image(nsImage: NSApplication.shared.applicationIconImage)
                    .resizable().scaledToFit().frame(width: 40, height: 40)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(state.t("center")).font(.headline)
                    Text(state.t("app")).font(.caption).foregroundStyle(.secondary)
                }
                .lineLimit(2)
            }
            .padding(.horizontal, 17).padding(.top, 20)

            Group {
                if solid || contrast == .increased {
                    actions(glass: false)
                } else {
                    GlassEffectContainer(spacing: 5) { actions(glass: true) }
                }
            }
            .controlSize(.large).padding(.horizontal, 15)

            List(selection: $state.section) {
                ForEach(DocumentCenterIndex.Section.allCases, id: \.self) { section in
                    Label {
                        Text(state.t(section.rawValue)).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                    } icon: { Image(systemName: section.icon) }
                        .badge(state.index.count(section))
                        .tag(section)
                }
            }
            .listStyle(.sidebar)
            .scrollContentBackground(.hidden)
            .accessibilityLabel(state.t("documents"))
            .disabled(state.busy)

            VStack(alignment: .leading, spacing: 12) {
                Divider()
                Button {
                    clearToken = state.revision
                    confirm = true
                } label: {
                    Label(state.t("clearHistory"), systemImage: "minus.circle")
                }
                .disabled(state.creating || state.index.historyCount == 0 || state.busy)
                .alert(state.t("clearTitle"), isPresented: $confirm) {
                    Button(state.t("cancel"), role: .cancel) {}
                    Button(state.t("clearConfirm"), role: .destructive) { state.clearConfirmed(clearToken) }
                } message: { Text(state.t("clearMessage")) }

                Button { settings.toggle() } label: {
                    Label(state.t("settings"), systemImage: "gearshape")
                }
                .disabled(state.busy)
                .popover(isPresented: $settings, arrowEdge: .trailing) { preferences }
            }
            .lineLimit(2).buttonStyle(.borderless).foregroundStyle(.primary)
            .padding(.horizontal, 20).padding(.bottom, 20)
        }
        .frame(width: min(265, max(210, sidebarWidth)))
        .background(.bar)
    }

    private func actions(glass: Bool) -> some View {
        VStack(spacing: 9) {
            let create = Button { state.chooseTemplate(true) } label: {
                Label(state.t("newDocument"), systemImage: "plus").frame(maxWidth: .infinity)
            }
            .disabled(state.creating)
            let open = Button(action: state.pick) {
                Label(state.t("openFile"), systemImage: "folder").frame(maxWidth: .infinity)
            }
            if glass {
                create.buttonStyle(.glassProminent)
                open.buttonStyle(.glass)
            } else {
                create.buttonStyle(.borderedProminent)
                open.buttonStyle(.bordered)
            }
            if !state.t("documentTools").isEmpty {
                Menu {
                    Button { state.tool("smart") } label: { Label(state.t("smartFormat"), systemImage: "textformat") }
                    Button { state.tool("batch") } label: { Label(state.t("batchGenerate"), systemImage: "tablecells") }
                    Button { state.tool("tabs") } label: { Label(state.t("multiDocument"), systemImage: "rectangle.on.rectangle") }
                } label: {
                    Label(state.t("documentTools"), systemImage: "doc.text").frame(maxWidth: .infinity)
                }
                .accessibilityIdentifier("letter.center.tools")
                .disabled(state.busy || state.creating)
            }
            if state.active {
                Button(action: state.resume) {
                    Label(state.t("resume"), systemImage: "arrow.uturn.backward")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderless)
            }
        }
        .lineLimit(2).disabled(state.busy)
    }

    private var preferences: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(state.t("settings")).font(.headline)
            Picker(state.t("language"), selection: Binding(get: { state.language }, set: state.selectLanguage)) {
                ForEach(DocumentCenterState.languages, id: \.self) { code in
                    let name = Locale(identifier: code).localizedString(forIdentifier: code) ?? code
                    Text(code == "auto" ? state.t("auto") : name).tag(code)
                }
            }
            Picker(state.t("theme"), selection: Binding(get: { state.theme }, set: state.selectTheme)) {
                ForEach(DocumentCenterState.themes, id: \.self) { name in Text(state.t(name)).tag(name) }
            }
        }
        .disabled(state.busy)
        .frame(width: 345).padding(20)
    }
}

// MARK: - Search, filters and results

private struct CenterContent: View {
    @Bindable var state: DocumentCenterState
    @FocusState private var searching: Bool
    @State private var filters = false
    @State private var position = ScrollPosition(edge: .top)

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                Text(state.t(state.creating ? "chooseTemplate" : state.section.rawValue))
                    .font(.title.bold()).accessibilityAddTraits(.isHeader).lineLimit(2)
                if !state.creating {
                    Text(state.t("count").replacingOccurrences(of: "{count}", with: String(state.results.count)))
                        .foregroundStyle(.secondary).monospacedDigit()
                }
                Spacer(minLength: 0)
                if state.creating {
                    Button(state.t("cancel")) { state.chooseTemplate(false) }.keyboardShortcut(.cancelAction)
                } else {
                    Picker(state.t("documents"), selection: $state.grid) {
                        Label(state.t("grid"), systemImage: "square.grid.2x2").help(state.t("grid")).tag(true)
                        Label(state.t("list"), systemImage: "list.bullet").help(state.t("list")).tag(false)
                    }
                    .pickerStyle(.segmented).labelsHidden().labelStyle(.iconOnly).fixedSize()
                }
            }
            .padding(.top, 22)
            HStack(spacing: 12) {
                search
                if state.creating {
                    Picker(state.t("allGroups"), selection: $state.group) {
                        Text(state.t("allGroups")).tag("")
                        ForEach(state.index.groups, id: \.self) { group in Text(group).tag(group) }
                    }
                    .labelsHidden().frame(maxWidth: 210)
                } else {
                    Button { filters.toggle() } label: {
                        Label(state.t("filters"), systemImage: state.query.filtered
                              ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
                    }
                    .foregroundStyle(state.query.filtered ? Color.accentColor : Color.primary)
                    .popover(isPresented: $filters) { CenterFilters(state: state) }
                    Menu {
                        Picker(state.t("sort"), selection: $state.query.order) {
                            ForEach(DocumentCenterIndex.Order.allCases, id: \.self) { order in
                                Text(state.t(order.rawValue)).tag(order)
                            }
                        }
                        .pickerStyle(.inline)
                    } label: {
                        Label(state.t("sort"), systemImage: "arrow.up.arrow.down")
                    }
                    .fixedSize()
                }
            }
            .controlSize(.large)

            if state.busy {
                HStack { ProgressView().controlSize(.small); Text(state.t("busy")) }
            }
            if !state.notice.isEmpty {
                Label(state.notice, systemImage: "info.circle")
                    .foregroundStyle(.secondary).lineLimit(3).help(state.notice)
            }
            Divider()
            ScrollView {
                if state.creating {
                    CenterTemplates(state: state)
                } else if state.results.isEmpty && !state.busy {
                    empty
                } else {
                    let columns = state.grid
                        ? [GridItem(.adaptive(minimum: 174, maximum: 260), spacing: 16, alignment: .top)]
                        : [GridItem(.flexible())]
                    LazyVGrid(columns: columns, spacing: state.grid ? 16 : 3) {
                        ForEach(state.results) { row in
                            CenterCell(state: state, row: row)
                        }
                    }
                    .padding(5)
                    .id(state.surface)
                }
            }
            .scrollPosition($position)
            .onChange(of: state.section) { position.scrollTo(edge: .top) }
            .onChange(of: state.query) { position.scrollTo(edge: .top) }
            .onChange(of: state.grid) { position.scrollTo(edge: .top) }
            .onChange(of: state.creating) { position.scrollTo(edge: .top) }
            .onChange(of: state.templateSearch) { position.scrollTo(edge: .top) }
            .onChange(of: state.group) { position.scrollTo(edge: .top) }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .padding(.horizontal, 24).padding(.bottom, 12)
        .onChange(of: state.focusToken, initial: true) { searching = true }
    }

    private var search: some View {
        let binding = state.creating ? $state.templateSearch : $state.query.text
        return HStack(spacing: 7) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
            TextField(state.t(state.creating ? "searchTemplates" : "search"), text: binding)
                .textFieldStyle(.plain).focused($searching)
                .onExitCommand {
                    if !binding.wrappedValue.isEmpty { binding.wrappedValue = "" }
                    else if state.creating { state.chooseTemplate(false) }
                    else { searching = false }
                }
            if !binding.wrappedValue.isEmpty {
                Button {
                    binding.wrappedValue = ""
                    searching = true
                } label: { Label(state.t("clearSearch"), systemImage: "xmark.circle.fill") }
                .labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(.secondary)
                .help(state.t("clearSearch"))
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 8)
        .background(.background.secondary, in: Capsule())
        .overlay(Capsule().strokeBorder(searching ? Color.accentColor : Color(nsColor: .separatorColor),
                                        lineWidth: searching ? 2 : 1))
    }

    @ViewBuilder private var empty: some View {
        let narrowed = state.query.filtered || state.query.searching
        ContentUnavailableView {
            Label(state.t(narrowed ? "noMatches" : state.section.empty),
                  systemImage: narrowed ? "magnifyingglass" : state.section.icon)
        } actions: {
            if narrowed {
                Button(state.t("reset")) { state.reset(includingSearch: true) }
            } else {
                Button(state.t("blank")) { state.create() }
                Button(state.t("moreTemplates")) { state.chooseTemplate(true) }
            }
        }
        .padding(.top, 38)
    }
}

private struct CenterFilters: View {
    @Bindable var state: DocumentCenterState
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(state.t("filters")).font(.headline)
            choices("project", state.index.projects, $state.query.project)
            choices("kind", state.index.kinds, $state.query.kind)
            choices("format", state.index.formats, $state.query.format)
            Picker(state.t("date"), selection: $state.query.period) {
                ForEach(DocumentCenterIndex.Period.allCases, id: \.self) { period in
                    Text(state.t(period.rawValue)).tag(period)
                }
            }
            Text(state.t("byDate")).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            HStack {
                Button(state.t("reset")) { state.reset() }.disabled(!state.query.filtered)
                Spacer()
                Button(state.t("close")) { dismiss() }.keyboardShortcut(.cancelAction)
            }
        }
        .frame(width: 330).padding(18)
    }

    private func choices(_ key: String, _ values: [String], _ binding: Binding<String>) -> some View {
        Picker(state.t(key), selection: binding) {
            Text(state.t("any")).tag("")
            ForEach(values, id: \.self) { value in
                Text(key == "kind" ? state.index.kindName(value) : value).lineLimit(1).tag(value)
            }
        }
        .disabled(values.isEmpty)
    }
}

private struct TemplateCard: ButtonStyle {
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.isEnabled) private var enabled
    @State private var hovering = false
    let blank: Bool

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: 13, style: .continuous)
        let highlighted = enabled && (hovering || configuration.isPressed)
        let accent = Color.accentColor
        let outline = highlighted || blank ? accent : Color(nsColor: .separatorColor)
        return configuration.label
            .frame(maxWidth: .infinity, minHeight: 78, alignment: .leading)
            .padding(.horizontal, 15)
            .background {
                shape.fill(Color(nsColor: .controlBackgroundColor))
                shape.fill(accent.opacity(configuration.isPressed ? 0.16 : highlighted ? 0.09 : blank ? 0.055 : 0))
                shape.strokeBorder(outline, lineWidth: contrast == .increased ? 2 : 1)
            }
            .contentShape(shape)
            .onHover { hovering = $0 }
            .opacity(enabled ? 1 : 0.55)
    }
}

private struct CenterTemplates: View {
    let state: DocumentCenterState

    // Match the stable catalog identifier, never its translated display name.
    private func symbol(_ id: String) -> String {
        switch id {
        case "工作联系函", "函": return "envelope"
        case "会议纪要", "会议通知", "约谈记录表": return "person.2"
        case "公告", "通知", "印发通知", "对外通知", "温馨提示": return "megaphone"
        case "报告", "请示", "项目请示": return "doc.text.magnifyingglass"
        case "项目合同", "合同", "协议": return "signature"
        default: return "doc.text"
        }
    }

    private func icon(_ name: String) -> some View {
        Image(systemName: name)
            .font(.system(size: 20, weight: .medium))
            .foregroundStyle(Color.accentColor)
            .frame(width: 30)
            .accessibilityHidden(true)
    }

    var body: some View {
        let choices = state.index.matchingTemplates(state.templateSearch, group: state.group)
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 205, maximum: 310), spacing: 14)], spacing: 14) {
            Button { state.create() } label: {
                HStack(spacing: 12) {
                    icon("doc.badge.plus")
                    Text(state.t("blank")).font(.headline).lineLimit(2).multilineTextAlignment(.leading)
                }
            }
            .buttonStyle(TemplateCard(blank: true))
            ForEach(choices) { template in
                Button { state.create(template) } label: {
                    HStack(spacing: 12) {
                        icon(symbol(template.id))
                        VStack(alignment: .leading, spacing: 4) {
                            Text(template.label).font(.headline).lineLimit(2).multilineTextAlignment(.leading)
                            if !template.group.isEmpty {
                                Text(template.group).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                }
                .buttonStyle(TemplateCard(blank: false)).help(template.label)
            }
        }
        .controlSize(.large).disabled(state.busy).padding(5)
        if choices.isEmpty && !state.busy {
            Text(state.t("noTemplates")).foregroundStyle(.secondary).padding()
        }
    }
}

// MARK: - Native document items

private struct CenterCell: View {
    let state: DocumentCenterState
    let row: DocumentCenterIndex.Row
    @State private var hovered = false
    @FocusState private var focused: Bool
    @Environment(\.colorSchemeContrast) private var contrast

    private var title: String { row.title.isEmpty ? state.t("untitled") : row.title }
    private var star: String { state.t(row.favorite ? "removeFavorite" : "addFavorite") }
    private var selected: Bool { state.selection == row.id }
    private var details: String {
        [row.sourceLabel.map(state.t) ?? "", row.project, state.index.kindName(row.kindKey), row.format.uppercased()]
            .filter { !$0.isEmpty }.joined(separator: " · ")
    }
    private var date: String {
        let info = row.displayedDate(state.query.order)
        guard let date = info.value else { return state.t(info.key) }
        return state.t(info.key) + " " +
            date.formatted(.dateTime.locale(state.index.locale).year().month().day().hour().minute())
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 13, style: .continuous)
        HStack(alignment: state.grid ? .bottom : .center, spacing: 0) {
            Button { state.open(row) } label: {
                let cover = CenterCover(row: row, loader: state.thumbnails,
                                        type: row.format.isEmpty ? state.t("unknown") : row.format.uppercased(),
                                        grid: state.grid)
                if state.grid {
                    VStack(alignment: .leading, spacing: 10) {
                        cover
                        description
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                } else {
                    HStack(spacing: 14) {
                        cover
                        description
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
            }
            .buttonStyle(.plain)
            .focused($focused)
            .onChange(of: focused) { if focused { state.select(row) } }
            .accessibilityLabel([title, details, date, row.missing ? state.t("missingFile") : "",
                                 state.t(row.missing ? "openFile" : "open")]
                .filter { !$0.isEmpty }.joined(separator: ", "))
            .accessibilityAddTraits(selected ? .isSelected : [])
            .help(row.missing ? state.t("missingFile") : [title, details, date].joined(separator: "\n"))
            if !state.grid { favorite }
        }
        .overlay(alignment: .bottomTrailing) {
            if state.grid { favorite }
        }
        .padding(state.grid ? 10 : 8)
        .background {
            shape.fill(selected ? Color.accentColor.opacity(0.12) : hovered
                       ? Color.primary.opacity(0.06) : Color.clear)
        }
        .overlay {
            shape.strokeBorder(selected ? Color.accentColor : Color(nsColor: .separatorColor),
                               lineWidth: selected || contrast == .increased ? 2 : hovered || state.grid ? 1 : 0)
                .allowsHitTesting(false)
        }
        .onHover { hovered = $0 }
        .contextMenu {
            Button(state.t(row.missing ? "openFile" : "open")) { state.open(row) }
            Button(star) { state.favorite(row) }
        }
        .disabled(state.busy)
    }

    private var description: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.headline).lineLimit(state.grid ? 2 : 1, reservesSpace: state.grid)
                .truncationMode(.middle)
            if row.missing {
                Label(state.t("missing") + " · " + state.t("openFile"),
                      systemImage: "exclamationmark.triangle").lineLimit(2)
            } else {
                Text(details).foregroundStyle(.secondary).lineLimit(1)
            }
            Text(date).font(.caption).foregroundStyle(.secondary).lineLimit(state.grid ? 2 : 1)
        }
        .multilineTextAlignment(.leading)
        .padding(.trailing, state.grid ? 30 : 0)
    }

    private var favorite: some View {
        Button { state.favorite(row) } label: {
            Image(systemName: row.favorite ? "star.fill" : "star")
                .foregroundStyle(row.favorite ? Color.accentColor : Color.secondary)
                .frame(width: 29, height: 29).contentShape(Circle())
        }
        .buttonStyle(.plain).help(star)
        .accessibilityLabel(star + " " + title)
    }
}

private struct CenterCover: View {
    let row: DocumentCenterIndex.Row
    let loader: CenterThumbnails
    let type: String
    let grid: Bool
    @State private var visible = false
    @State private var token: UUID?
    @State private var cover: (key: CenterThumbnails.Key, image: NSImage)?

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 7).fill(.background.secondary)
            if let cover, cover.key == row.coverKey {
                Image(nsImage: cover.image).resizable().scaledToFit()
                    .background(.white)
                    .shadow(color: .black.opacity(0.15), radius: 2, y: 1)
                    .padding(grid ? 10 : 3)
            } else {
                VStack(spacing: 6) {
                    Image(systemName: row.missing ? "doc.badge.ellipsis" : "doc")
                        .font(.system(size: grid ? 36 : 21, weight: .light))
                    Text(type).font(.caption2.weight(.semibold)).lineLimit(1)
                }
                .foregroundStyle(.secondary)
            }
        }
        .frame(width: grid ? nil : 56, height: grid ? 168 : 64)
        .frame(maxWidth: grid ? .infinity : nil)
        .accessibilityHidden(true)
        .onScrollVisibilityChange(threshold: 0.01) { visible = $0 }
        .onChange(of: visible ? row.coverKey : nil, initial: true) {
            stop()
            guard let key = row.coverKey else { return }
            token = loader.load(row, visible: visible) { result in
                cover = result.map { (key, $0) }
            }
        }
        .onDisappear {
            visible = false
            stop()
        }
    }

    private func stop() {
        loader.cancel(token)
        token = nil
        cover = nil
    }
}
#endif
