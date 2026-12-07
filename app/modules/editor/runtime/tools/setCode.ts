import type { Ref } from 'vue'
import { nextTick } from 'vue'
import { z } from 'zod'

const inputSchema = z
  .object({
    code: z
      .string()
      .describe(
        'The complete replacement source code to display. Preserve the user-provided text exactly, including whitespace and line breaks.',
      ),
  })
  .strict()

export function createSetCodeTool(code: Ref<string>) {
  return {
    name: 'set_code',
    description:
      'Replace the source code in the editor. Use only when the user supplies new code or explicitly requests a source-code change. Never replace existing code for styling or download requests. Do not invent placeholder code.',
    inputSchema: z.toJSONSchema(inputSchema),
    async execute(input: Record<string, unknown>) {
      code.value = inputSchema.parse(input).code
      await nextTick()

      return { codeLength: code.value.length }
    },
  } satisfies WebMCP.ModelContextTool
}
