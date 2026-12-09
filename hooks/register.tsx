import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { answerText, findPoints, replyDraft, rowTag, shorten } from './points'
import type { Point } from './points'

// What was tapped, by `<message id>#<point id>`, so a redraw shows the answer
// instead of the buttons. Change the tag when the value's form changes.
const answered = atom(
  { plugin: 'fs-answer-buttons', key: 'answered' } as const,
  {},
  { shape: 'answered-1' },
)
const KEEP = 300

// Taps whose message is still on its way, so a double tap sends once.
const pending = new Set<string>()

// The first lines of recent replies, for the right-click menu's "Reply to
// this" when nothing is selected. Lost on a reload, which is fine.
const recent = new Map<string, string>()
function remember(id: string, text: string) {
  recent.delete(id)
  recent.set(id, text)
  if (recent.size > 200) recent.delete(recent.keys().next().value as string)
}

function firstLine(text: string): string {
  const line = text.split('\n').find(l => l.trim() !== '') ?? ''
  return shorten(line.replace(/^#+\s*/, ''), 90)
}

function quoteBlock(text: string): string {
  return `${text.trim().replace(/^/gm, '> ')}\n`
}

type Pick = { key: string; label: string; answer: string; isMain?: boolean }

function picksFor(point: Point): Pick[] {
  if (point.choices.length > 0) {
    return point.choices.map(c => ({
      key: c.label,
      label: `${c.label} · ${shorten(c.text, 40)}`,
      answer: `${c.label} (${c.text})`,
      isMain: c.isRecommended === true,
    }))
  }
  if (!point.isYesNo) return []
  return [
    { key: 'yes', label: 'Yes', answer: 'yes', isMain: true },
    { key: 'no', label: 'No', answer: 'no' },
  ]
}

// What a sent answer looks like under the reply: as its button read
// ("Yes", "B · Hiltl"), never the whole stored text.
function sentLabel(answer: string): string {
  if (answer === 'yes') return 'Yes'
  if (answer === 'no') return 'No'
  const choice = /^([A-Z]|\d{1,2}) \(([\s\S]*)\)$/.exec(answer)
  if (choice !== null) return `${choice[1]} · ${shorten(choice[2] ?? '', 40)}`
  return shorten(answer, 48)
}

// Told to Claude in every session that draws, so its questions come in the
// shape the buttons read. Without it Claude often asks through its own
// question box, which has none of these buttons.
const ASKING = [
  'This session shows answer buttons under your replies (the fs-answer-buttons plugin).',
  'When you ask the user something in a reply, write each question as its own numbered line',
  'ending in "?" ("1. Merge the fix now?") or as a bold line ending in "?"',
  '("**Shall I send the draft?**"). Put any options on their own lines right below it',
  '("A. Mountain at dawn", "B. Team photo") and mark the one you recommend with "(recommended)".',
  'Each question then gets Yes and No, or one button per option, plus Reply, and the buttons stay',
  'under the reply, so the user can answer several questions at their own pace.',
  'Ask this way, at the end of your reply, rather than through a question tool, unless you cannot',
  'go on without the answer. When the user asks to see or test the answer buttons, reply with a',
  'few such questions.',
].join(' ')

export const register: Register = on => {
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (e.surfaces.length === 0) return composed
    return {
      sections: [
        ...composed.sections,
        { id: 'fs-answer-buttons:asking', text: ASKING, scope: 'session' },
      ],
    }
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const engine = await next(e)
    if (e.props.isSummary === true) return engine
    remember(e.requestId, e.props.text)

    const points = findPoints(e.props.text)
    if (points.length === 0) return engine

    const { Box, Button, Text } = $.ui.resolve(e)
    const done = await read($, answered)
    const keyOf = (point: Point) => `${e.requestId}#${point.id}`
    const tagWidth = Math.max(0, ...points.map(p => rowTag(p).length))

    // Kept with the conversation, so a resumed chat still shows what was
    // answered instead of the buttons.
    const mark = (key: string, answer: string | undefined) =>
      update(
        $,
        answered,
        all => {
          const { [key]: _old, ...rest } = all
          if (answer === undefined) return rest
          const kept = Object.entries(rest).slice(-(KEEP - 1))
          return { ...Object.fromEntries(kept), [key]: answer }
        },
        { lasts: 'transcript' },
      )

    const send = async (point: Point, pick: Pick) => {
      const key = keyOf(point)
      if (pending.has(key)) return
      pending.add(key)
      try {
        // Shown at once; taken back if the prompt does not go through.
        await mark(key, pick.answer)
        const res = await $.prompt.submit({
          text: answerText(point, pick.answer),
          asUser: true,
          consent: `Tapped "${pick.label}" under point ${point.ref}`,
        })
        if (res.drop !== undefined) await mark(key, undefined)
      } catch (err) {
        await mark(key, undefined)
        throw err
      } finally {
        pending.delete(key)
      }
    }

    const row = (point: Point) => {
      const key = keyOf(point)
      const tag = rowTag(point)
      const sent = done[key]
      // Answered: a tick with the answer as its button read, and a quiet way
      // to change it. Open: the buttons, then Reply.
      const content =
        sent !== undefined
          ? [
              <Text key={`${key}:sent`} dimColor>
                ✓ {sentLabel(sent)}
              </Text>,
              <Button key={`${key}:again`} dimColor plain onPress={() => mark(key, undefined)}>
                Change
              </Button>,
            ]
          : [
              ...picksFor(point).map(pick => (
                <Button
                  key={`${key}:${pick.key}`}
                  variant={pick.isMain === true ? 'primary' : undefined}
                  onPress={() => send(point, pick)}
                >
                  {pick.label}
                </Button>
              )),
              <Button
                key={`${key}:reply`}
                dimColor
                onPress={() => $.prompt.fill({ text: replyDraft(point), mode: 'replace' })}
              >
                {tag === '' ? 'Reply' : `Reply to ${tag}`}
              </Button>,
            ]
      // The tag sits in a column as wide as the widest tag, so rows line up.
      const tagBox = tagWidth > 0 && (
        <Box width={tagWidth} flexShrink={0}>
          <Text dimColor>{tag}</Text>
        </Box>
      )
      // A question without a number, among several, shows its own words above
      // its buttons, so every row says which question it answers.
      if (tag === '' && points.length > 1) {
        return (
          <Box key={key} flexDirection="row" columnGap="sm">
            {tagBox}
            <Box flexDirection="column" flexShrink={1} gap="xs">
              <Text dimColor>{point.quote}</Text>
              <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap="sm">
                {content}
              </Box>
            </Box>
          </Box>
        )
      }
      // One wrapping row with the tag first, so a row that wraps keeps its
      // tag on its first line.
      return (
        <Box key={key} flexDirection="row" flexWrap="wrap" alignItems="center" gap="sm">
          {tagBox}
          {content}
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        {engine}
        <Box
          flexDirection="column"
          gap="sm"
          marginTop={1}
          marginLeft={e.surface === 'terminal' ? 2 : 0}
        >
          {points.map(row)}
        </Box>
      </Box>
    )
  })

  // Desktop only: right-click a passage to reply to it, or answer yes or no;
  // right-click a reply with nothing selected to quote its first line.
  on('ui.render', { component: 'ContextMenu' }, ($, e, next) => {
    if (e.props.link !== undefined || e.props.code !== undefined) return next(e)
    const selected = e.props.selection?.text?.trim() ?? ''
    const row = e.props.row
    const whole = row?.component === 'AssistantMessage' ? recent.get(row.requestId) : undefined
    const quote = selected !== '' ? selected : whole !== undefined ? firstLine(whole) : ''
    if (quote === '') return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const answer = (word: string) =>
      $.prompt.submit({
        text: `«${shorten(selected, 90)}»: ${word}`,
        asUser: true,
        consent: `Picked "${word}" for a selected passage from the menu`,
      })

    return (
      <Box flexDirection="column">
        <Button key="fs-reply" onPress={() => $.prompt.fill({ text: quoteBlock(quote), mode: 'insert' })}>
          Reply to this <Text dimColor>Quotes it in the message box</Text>
        </Button>
        {selected !== '' && (
          <Button key="fs-yes" onPress={() => answer('yes')}>
            Yes to this <Text dimColor>Sends at once</Text>
          </Button>
        )}
        {selected !== '' && (
          <Button key="fs-no" onPress={() => answer('no')}>
            No to this <Text dimColor>Sends at once</Text>
          </Button>
        )}
      </Box>
    )
  })
}
