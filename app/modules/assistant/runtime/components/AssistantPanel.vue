<script lang="ts">
import { useChat } from '@ai-sdk/vue'
import { isPartStreaming, isToolStreaming } from '@nuxt/ui/utils/ai'
import {
  DirectChatTransport,
  getToolName,
  isDynamicToolUIPart,
  isReasoningUIPart,
  isStepCount,
  isTextUIPart,
  ToolLoopAgent,
} from 'ai'
import { useLLM } from '../composables/useLLM'
import { createAssistantTools } from '../utils/createAssistantTools'
import { withEditorContext } from '../utils/withEditorContext'
import AssistantMarkdown from './AssistantMarkdown'

const assistantPanel = tv({
  slots: {
    state: 'm-auto flex max-w-sm flex-col items-center gap-3 text-center',
    messageList: 'flex flex-col gap-5',
    message: 'max-w-[85%] rounded-lg px-3 py-2 text-sm leading-6 space-y-1',
    userMessage: 'ml-auto whitespace-pre-wrap bg-elevated',
    assistantMessage: 'mr-auto w-full max-w-none',
    loading: 'px-3 pt-2 text-sm leading-6',
    error: 'text-error',
    empty: 'text-muted',
  },
})

interface AssistantPanelProps {
  tools: readonly WebMCP.ModelContextTool[]
  code: string
  open: boolean
  class?: any
  ui?: Partial<Omit<typeof assistantPanel.slots, 'root'>>
}
interface AssistantPanelEmits {}
interface AssistantPanelSlots {}
</script>

<script lang="ts" setup>
const props = defineProps<AssistantPanelProps>()
defineEmits<AssistantPanelEmits>()
defineSlots<AssistantPanelSlots>()

const { track } = useAnalytics()
const { getModel } = useLLM()

const transport = shallowRef<DirectChatTransport | null>()
const { clearError, error, messages, sendMessage, status, stop } = useChat(() => ({
  transport: transport.value!,
  onError: () => track('assistant_message_failure', {}),
  onFinish: ({ isAbort, isError, isDisconnect }) => {
    if (!isAbort && !isError && !isDisconnect) track('assistant_message_success', {})
  },
}))

onMounted(() => {
  const tools = createAssistantTools(props.tools)

  const agent = new ToolLoopAgent({
    instructions: `You control the existing code editor on code.soubiran.dev. Carry out only the user's requested changes. The current code is already available for styling and capture; do not ask the user to paste it again or replace it with a placeholder.

Choose only the tools needed:
- Source-code changes: set_code.
- Visual changes: set_code_options with only requested fields and exact schema values. Omit unchanged fields.
- An explicit image capture, download, export, or save request: capture_code with {} after requested edits succeed.

Examples of complete workflows:
User: "Set the background to blue."
Call set_code_options with {"gradient":"blue"}. Then confirm and stop. No other tools.
User: "Add the title Hello, browser and use blue."
Call set_code_options with {"title":"Hello, browser","gradient":"blue"}. Then confirm and stop.
User: "Make it orange and download it."
Call set_code_options with {"gradient":"orange"}, then capture_code with {}. Then confirm and stop.

Call tools one at a time without narration. Complete every action in the latest user request before replying; a successful styling tool call does not complete a requested download. Finish with one short sentence confirming only successful actions. Do not explain tool names or offer follow-up tasks.`,
    model: getModel(),
    temperature: 0,
    tools,
    stopWhen: isStepCount(6),
    prepareCall: ({ prompt, messages, ...settings }) => ({
      ...settings,
      messages: withEditorContext(
        messages ?? (typeof prompt === 'string' ? [{ role: 'user', content: prompt }] : (prompt ?? [])),
        props.code,
      ),
    }),
  })
  transport.value = new DirectChatTransport({ agent })
})

const open = defineModel('open', { default: false })

const input = ref('')
async function submit() {
  if (!input.value.trim().length) {
    return
  }

  if (!transport.value || status.value !== 'ready') {
    return
  }

  track('assistant_message_send', {})
  sendMessage({ text: input.value })
  input.value = ''
}

function stopResponse() {
  track('assistant_message_stop', {})
  stop()
}

function clear() {
  track('assistant_clear', {})
  clearError()
  input.value = ''
  messages.value = []
}

watch([() => open.value], async ([isPanelOpen]) => {
  track(isPanelOpen ? 'assistant_open' : 'assistant_close', {})
  if (!isPanelOpen) {
    return
  }

  await nextTick()
  document.querySelector<HTMLTextAreaElement>('[data-local-assistant-prompt] textarea')?.focus()
})

const ui = computed(() => assistantPanel())
</script>

<template>
  <USidebar
    v-model:open="open"
    side="right"
    rail
    title="Local assistant"
    close
    :style="{ '--sidebar-width': '24rem' }"
    :ui="{ footer: 'p-0', actions: 'gap-0.5', container: 'left-auto!' }"
    :class="props.class"
  >
    <template #actions>
      <UButton
        label="Clear"
        color="neutral"
        variant="ghost"
        size="xs"
        :disabled="messages.length === 0"
        @click="clear()"
      />
    </template>

    <template #default>
      <div
        v-if="status === 'ready' && messages.length === 0"
        :class="ui.state({ class: [props.ui?.state, props.ui?.empty] })"
      >
        <p class="font-medium text-default">Ask me anything</p>
        <p>Responses stay on this device and disappear when this page reloads.</p>
      </div>

      <UChatMessages
        v-else
        :messages="messages"
        :status="status"
        should-auto-scroll
        auto-scroll-icon="i-ph-arrow-down"
        :auto-scroll="{ label: 'Scroll to latest messages', ui: { label: 'sr-only' } }"
        :class="ui.messageList({ class: props.ui?.messageList })"
        :ui="{ viewport: 'sticky top-auto bottom-4 h-0' }"
      >
        <article
          v-for="message in messages"
          :key="message.id"
          :class="
            ui.message({
              class: [
                props.ui?.message,
                message.role === 'user'
                  ? [ui.userMessage(), props.ui?.userMessage]
                  : [ui.assistantMessage(), props.ui?.assistantMessage],
              ],
            })
          "
        >
          <template v-for="(part, index) in message.parts" :key="`${message.id}-${part.type}-${index}`">
            <p v-if="message.role === 'user' && isTextUIPart(part)">
              {{ part.text }}
            </p>

            <template v-else-if="message.role === 'assistant'">
              <UChatReasoning
                v-if="isReasoningUIPart(part)"
                :text="part.text"
                :streaming="isPartStreaming(part)"
                icon="i-ph-brain"
                chevron="leading"
              >
                <Suspense>
                  <AssistantMarkdown :value="part.text" :streaming="isPartStreaming(part)" />
                </Suspense>
              </UChatReasoning>

              <Suspense v-else-if="isTextUIPart(part) && part.text.length > 0">
                <AssistantMarkdown :value="part.text" :streaming="isPartStreaming(part)" />
              </Suspense>

              <UChatTool
                v-else-if="isDynamicToolUIPart(part)"
                :text="getToolName(part)"
                :state="part.state"
                :streaming="isToolStreaming(part)"
              />
            </template>
          </template>
        </article>

        <p v-if="status === 'error' && error" :class="ui.error({ class: props.ui?.error })">
          {{ error.message }}
        </p>

        <template #indicator>
          <UChatShimmer text="Loading..." :spread="5" :class="ui.loading({ class: props.ui?.loading })" />
        </template>
      </UChatMessages>
    </template>

    <template #footer>
      <UChatPrompt
        v-model="input"
        data-local-assistant-prompt
        :rows="1"
        autoresize
        class="rounded-none"
        @submit.prevent="submit"
      >
        <template #footer>
          <div class="pl-2 w-full flex items-center justify-between">
            <span class="text-xs text-dimmed flex flex-row gap-1">
              Line break <UKbd class="font-sans" size="sm">⇧</UKbd><UKbd class="font-sans" size="sm">↵</UKbd>
            </span>

            <UButton
              :icon="
                status === 'ready' ? 'i-ph-paper-plane-tilt' : status === 'error' ? 'i-ph-arrow-clockwise' : 'i-ph-stop'
              "
              :aria-label="status === 'streaming' ? 'Stop response' : 'Send message'"
              color="neutral"
              size="sm"
              :disabled="!transport || status !== 'ready' || !input.trim().length"
              @click="status === 'streaming' ? stopResponse() : submit()"
            />
          </div>
        </template>
      </UChatPrompt>
    </template>
  </USidebar>
</template>
