<script setup lang="ts">
import { basicSetup } from 'codemirror'
import { Compartment, EditorState } from '@codemirror/state'
import { indentWithTab } from '@codemirror/commands'
import { cpp } from '@codemirror/lang-cpp'
import { go } from '@codemirror/lang-go'
import { java } from '@codemirror/lang-java'
import { javascript } from '@codemirror/lang-javascript'
import { php } from '@codemirror/lang-php'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import {
  StreamLanguage,
  defaultHighlightStyle,
  syntaxHighlighting,
} from '@codemirror/language'
import { c, csharp, kotlin } from '@codemirror/legacy-modes/mode/clike'
import { gas } from '@codemirror/legacy-modes/mode/gas'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { swift } from '@codemirror/legacy-modes/mode/swift'
import { EditorView, keymap, placeholder as placeholderExtension } from '@codemirror/view'

const props = defineProps<{
  modelValue: string
  languageKey: string
  placeholder?: string
  readonly?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const editorRoot = ref<HTMLElement | null>(null)

let view: EditorView | null = null
const languageCompartment = new Compartment()
const placeholderCompartment = new Compartment()
const readonlyCompartment = new Compartment()

const editorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--background)',
    color: 'var(--foreground)',
    height: '100%',
    overflow: 'hidden',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    fontFamily: '"JetBrains Mono", "Fira Code", monospace',
  },
  '.cm-content': {
    minHeight: '100%',
    padding: '12px 16px',
    caretColor: 'var(--foreground)',
    boxSizing: 'border-box',
  },
  '.cm-gutters': {
    backgroundColor: 'color-mix(in oklab, var(--muted) 50%, transparent)',
    color: 'var(--muted-foreground)',
    borderRight: '1px solid var(--border)',
    height: '100%',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--muted)',
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in oklab, var(--muted) 45%, transparent)',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 12px 0 8px',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--foreground)',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in oklab, var(--ring) 20%, transparent) !important',
  },
})

function getLanguageExtension(languageKey: string) {
  switch (languageKey) {
    case 'c17':
      return StreamLanguage.define(c)
    case 'cpp17':
    case 'cpp26':
      return cpp()
    case 'csharp':
      return StreamLanguage.define(csharp)
    case 'go':
      return go()
    case 'java17':
      return java()
    case 'node22':
      return javascript()
    case 'kotlin':
      return StreamLanguage.define(kotlin)
    case 'nasm64':
      return StreamLanguage.define(gas)
    case 'php':
      return php()
    case 'pypy3':
    case 'python3':
      return python()
    case 'ruby':
      return StreamLanguage.define(ruby)
    case 'rust':
      return rust()
    case 'swift':
      return StreamLanguage.define(swift)
    case 'typescript-node22':
      return javascript({ typescript: true })
    default:
      return []
  }
}

onMounted(() => {
  if (!editorRoot.value) return

  view = new EditorView({
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        basicSetup,
        keymap.of([indentWithTab]),
        EditorState.tabSize.of(2),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        languageCompartment.of(getLanguageExtension(props.languageKey)),
        placeholderCompartment.of(
          props.placeholder ? placeholderExtension(props.placeholder) : [],
        ),
        readonlyCompartment.of([
          EditorState.readOnly.of(!!props.readonly),
          EditorView.editable.of(!props.readonly),
        ]),
        editorTheme,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            emit('update:modelValue', update.state.doc.toString())
          }
        }),
      ],
    }),
    parent: editorRoot.value,
  })
})

watch(
  () => props.modelValue,
  (nextValue) => {
    if (!view) return
    const currentValue = view.state.doc.toString()
    if (currentValue === nextValue) return

    view.dispatch({
      changes: {
        from: 0,
        to: currentValue.length,
        insert: nextValue,
      },
    })
  },
)

watch(
  () => props.languageKey,
  (languageKey) => {
    if (!view) return
    view.dispatch({
      effects: languageCompartment.reconfigure(getLanguageExtension(languageKey)),
    })
  },
)

watch(
  () => props.placeholder,
  (placeholder) => {
    if (!view) return
    view.dispatch({
      effects: placeholderCompartment.reconfigure(
        placeholder ? placeholderExtension(placeholder) : [],
      ),
    })
  },
)

watch(
  () => props.readonly,
  (readonly) => {
    if (!view) return
    view.dispatch({
      effects: readonlyCompartment.reconfigure([
        EditorState.readOnly.of(!!readonly),
        EditorView.editable.of(!readonly),
      ]),
    })
  },
)

onBeforeUnmount(() => {
  view?.destroy()
  view = null
})
</script>

<template>
  <div class="oj-code-editor-shell w-full">
    <div ref="editorRoot" class="oj-code-editor-host h-full w-full" />
  </div>
</template>

<style>
.oj-code-editor-shell {
  height: 320px;
  overflow: hidden;
}

.oj-code-editor-host,
.oj-code-editor-host .cm-editor,
.oj-code-editor-host .cm-scroller {
  height: 100%;
}

.oj-code-editor-host .cm-scroller {
  overflow: auto;
}

.oj-code-editor-host .cm-content,
.oj-code-editor-host .cm-gutters,
.oj-code-editor-host .cm-gutter {
  min-height: 100%;
}

@media (min-width: 768px) {
  .oj-code-editor-shell {
    height: 400px;
  }
}
</style>
