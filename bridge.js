// Connect the browser capabilities outside ui.web's drawing and input protocol.
export function connect(wasm, handle, surface, listen, redraw) {
  const key = surface.dataset.storage
  const encode = new TextEncoder()
  const decode = new TextDecoder('utf-8', { fatal: true })
  const remaining = document.getElementById('remaining')
  let editing = null

  function buffer(size, use) {
    const ptr = wasm.blood_alloc(size, 16) >>> 0
    if (!ptr) throw Error('No memory for browser message')
    try { return use(ptr) } finally { wasm.blood_free(ptr, size) }
  }

  function notify(action, refresh = true) {
    const stored = action === 'restore' ? localStorage.getItem(key) ?? '[]' : ''
    const bytes = encode.encode(JSON.stringify({ action, stored, route: location.hash }))
    buffer(bytes.length, ptr => {
      new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
      if (!wasm.notify_surface(handle, ptr, bytes.length)) throw Error('Invalid browser state')
    })
    if (refresh) redraw()
  }

  function read(size) {
    return buffer(size, ptr => {
      const len = wasm.read_surface_snapshot(handle, ptr, size) >>> 0
      if (!len) return null
      if (len > size) return read(len)
      return JSON.parse(decode.decode(new Uint8Array(wasm.memory.buffer, ptr, len)))
    })
  }

  notify('restore', false)
  listen(window, 'hashchange', () => notify('route'))
  listen(window, 'storage', event => {
    if (event.key === key || event.key === null) notify('restore')
  })
  const composer = () => surface.querySelector('input')
  listen(surface, 'keydown', event => {
    if (!(event.target instanceof HTMLInputElement) || event.isComposing || event.repeat) return
    const primary = event.target === composer()
    if (event.key === 'Enter' || (!primary && event.key === 'Escape')) {
      event.preventDefault()
      event.stopPropagation()
      notify(primary ? 'submit' : event.key === 'Enter' ? 'save' : 'cancel')
    }
  }, true)
  listen(surface, 'focusout', event => {
    if (event.target instanceof HTMLInputElement && event.target !== composer() && editing) {
      const previous = editing
      queueMicrotask(() => { if (previous === editing) notify('save') })
    }
  })
  return () => {
    const state = read(1024)
    if (!state) return
    if (localStorage.getItem(key) !== state.stored) localStorage.setItem(key, state.stored)
    if (location.hash !== state.route) location.hash = state.route
    if (remaining.textContent !== state.summary) remaining.textContent = state.summary
    const resized = surface.clientHeight !== state.height
    if (resized) surface.style.height = state.height + 'px'
    const draft = composer()
    if (draft) draft.placeholder = draft.ariaLabel
    if (editing === state.editing) return resized
    editing = state.editing
    queueMicrotask(() => {
      const field = surface.querySelectorAll('input')[editing ? 1 : 0]
      field?.focus({preventScroll: true})
      if (editing) field?.select()
    })
    return resized
  }
}
