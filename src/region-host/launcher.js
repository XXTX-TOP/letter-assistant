// Keep the launcher and the native command interface available from startup.
// Build the models, draft registry, shadow tree and font probe once, on demand.
function installRegionalEditor() {
  const slot = document.getElementById('laRegionalSlot') || document.querySelector('.editor');
  if (!slot || document.getElementById('laRegionalButton')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'link';
  button.id = 'laRegionalButton';
  button.setAttribute('aria-haspopup','dialog');
  button.setAttribute('aria-expanded','false');
  let view;
  function label() {
    if (view) return;
    const ui = window.letterAppLocale.get().ui;
    button.lang = ui;
    button.textContent = button.title = regionalEntry[regionalColumn(ui)];
  }
  function ensureView() {
    if (!view) {
      const log = globalThis.letterLog?.operation?.('REGION_INIT','web','prepare');
      try {
        view = createRegionalEditor(button);
        button.setAttribute('aria-controls','laRegionalDialog');
        log?.ok();
      } catch (err) {
        log?.fail();
        throw err;
      }
    }
    return view;
  }
  function open() { return ensureView().open(); }
  window.letterRegional = Object.freeze({
    batchTemplates: () => ensureView().batchTemplates(),
    openDraft: (file,valid) => ensureView().openDraft(file,valid),
    focus: () => view?.focus(),
    open, isOpen: () => view?.isOpen() ?? false,
    hasUnsaved: () => view?.hasUnsaved() ?? false,
    action: kind => view ? view.action(kind) : Promise.resolve(false)
  });
  label();
  document.addEventListener('la-locale-change',label);
  // A mouse press should not collapse the draft selection. Keep normal keyboard navigation.
  button.addEventListener('mousedown',event => event.preventDefault());
  button.addEventListener('click',open);
  if (slot.id === 'laRegionalSlot') slot.append(button);
  else slot.prepend(button);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',installRegionalEditor,{once:true});
else installRegionalEditor();
