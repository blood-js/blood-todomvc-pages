// Browser capabilities only. Blood supplies the DOM, event bindings and state.
const root = document.querySelector('#app')
const { instance } = await WebAssembly.instantiateStreaming(fetch('app.wasm'), {})
const wasm = instance.exports
wasm.__wasm_call_ctors?.()
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', {fatal: true})

function allocate(size) {
  const ptr = wasm.blood_alloc(size, 16) >>> 0
  if (!ptr) throw new Error('WebAssembly allocation failed')
  return ptr
}

function dispatch(event) {
  const bytes = encoder.encode(JSON.stringify(event))
  const input = allocate(bytes.length)
  try {
    new Uint8Array(wasm.memory.buffer, input, bytes.length).set(bytes)
    let capacity = 4096
    for (;;) {
      const size = capacity
      const output = allocate(size)
      try {
        const length = wasm.dispatch(input, bytes.length, output, size) >>> 0
        if (!length) throw new Error('Invalid input or saved data')
        if (length <= size) {
          return JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, output, length)))
        }
        capacity = length
      } finally {
        wasm.blood_free(output, size)
      }
    }
  } finally {
    wasm.blood_free(input, bytes.length)
  }
}

const {storage, initial} = root.dataset
function paint(action = '', target = root) {
  const stored = localStorage.getItem(storage) ?? initial
  const frame = dispatch({
    action, id: target.closest('[data-id]')?.dataset.id ?? crypto.randomUUID(),
    value: target.value ?? '', draft: root.querySelector('[data-draft]')?.value ?? '',
    route: location.hash, stored
  })
  if (frame.stored !== stored) localStorage.setItem(storage, frame.stored)
  root.innerHTML = frame.html
  root.querySelector('[autofocus]')?.focus({preventScroll: true})
}

function route(event) {
  if (event.isComposing || event.repeat) return
  const key = event.type === 'keydown' ? event.key.toLowerCase() : event.type
  if (event.type === 'keydown' && !['enter', 'escape'].includes(key)) return
  const action = event.target.dataset[key]
  if (!action) return
  if (event.type === 'keydown') event.preventDefault()
  paint(action, event.target)
}

for (const type of ['click', 'dblclick', 'change', 'keydown']) root.addEventListener(type, route)
// Replacing a focused node can fire blur synchronously. Ignore detached editors.
root.addEventListener('blur', event => queueMicrotask(() => {
  if (event.target.isConnected) route(event)
}), true)
window.addEventListener('hashchange', () => paint())
window.addEventListener('storage', event => {
  if (event.key === storage) paint()
})
paint()
