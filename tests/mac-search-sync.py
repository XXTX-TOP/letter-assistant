"""Check the real sidebar Return action with synthetic events, without AppKit."""
from pathlib import Path
import subprocess

source = (Path(__file__).resolve().parents[1] / 'packaging/MacWorkspace.swift').read_text(encoding='utf-8')
method = source[source.index('func enter() {'):source.index('@objc private func toggleAll()')]
fixture = """
struct Event {
    enum Kind { case keyDown }
    var type = Kind.keyDown
    var keyCode = 36
}
enum NSApp { static var currentEvent: Event? = Event() }
enum NSEvent { static var pressedMouseButtons = 0 }
class NSTextView {
    var marked = true
    func hasMarkedText() -> Bool { marked }
}
class Search {
    let editor = NSTextView()
    func currentEditor() -> Any? { editor }
}
class Sidebar {
    struct Row { let isGroup: Bool }
    let rows = [Row(isGroup: true), Row(isGroup: false)]
    let search = Search()
    var opened = [Int]()
    func open(_ i: Int) { opened.append(i) }
    func refresh() {}
""" + method + """
}
let sidebar = Sidebar()
sidebar.enter()
print(sidebar.opened)
sidebar.search.editor.marked = false
sidebar.enter()
print(sidebar.opened)
NSApp.currentEvent?.keyCode = 1
sidebar.enter()
print(sidebar.opened)
"""
result = subprocess.run(['swift', '-'], input=fixture, text=True, stdout=subprocess.PIPE, check=True)
if result.stdout.splitlines() != ['[]', '[1]', '[1]']:
    raise SystemExit('Unexpected template opens during composition / Return / typing: '+str(result.stdout.splitlines()))
print('Mac template search kept the marked draft and opened one result after commit.')
