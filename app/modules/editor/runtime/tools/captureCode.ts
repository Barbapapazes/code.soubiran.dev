import { z } from 'zod'

const inputSchema = z.object({}).strict()

export function createCaptureCodeTool(capture: () => Promise<void>) {
  return {
    name: 'capture_code',
    description:
      'Capture and download the code already in the editor as screenshot.png. Takes no arguments; the user does not need to paste code again. Call only when an image capture or download is requested, after all requested edits succeed.',
    inputSchema: z.toJSONSchema(inputSchema),
    async execute(input: Record<string, unknown>) {
      inputSchema.parse(input)
      await capture()

      return 'Downloaded the current code as screenshot.png.'
    },
  } satisfies WebMCP.ModelContextTool
}
