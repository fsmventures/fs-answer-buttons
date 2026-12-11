import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import { answerText, buttonText, findPoints, replyDraft, rowTag, shorten } from './points'
import type { Point } from './points'

// What was tapped, by `<message id>#<point id>`, so a redraw shows the answer
// instead of the buttons. Change the tag when the value's form changes.
const answered = atom(
  { plugin: 'answer-buttons', key: 'answered' } as const,
  {},
  { shape: 'answered-1' },
)
const KEEP = 300

// The passage the next message replies to, shown above the message box like
// a messenger's reply bar until the message goes out or ✕ clears it.
const replyTo = atom({ plugin: 'answer-buttons', key: 'replyTo' } as const, null)

// What each reply was sent in reply to, by the id of the row it was stored
// as, so the sent bubble can show it: a message sent at once is drawn from
// what was typed, without the quote that went out with it. By row, not by
// text: two replies that both say "test" keep their own quotes, and no other
// row picks one up. Kept with the conversation.
const quoted = atom({ plugin: 'answer-buttons', key: 'quoted' } as const, {}, { shape: 'quoted-2' })

// The reply just sent, until the row that stores it comes by.
let sending: { text: string; quote: string } | null = null

// Prompts the person wrote, not ones a plugin, task or peer sent.
const BY_PERSON = new Set(['composer', 'bridge', 'sdk'])

// Taps whose message is still on its way, so a double tap sends once.
const pending = new Set<string>()

// Recent replies by id, for the right-click menu on a reply with nothing
// selected. Lost on a reload; the replies on screen fill it again.
const recent = new Map<string, string>()
function remember(id: string, text: string) {
  recent.delete(id)
  recent.set(id, text)
  if (recent.size > 200) recent.delete(recent.keys().next().value as string)
}

// The start of a reply, enough for Claude to know which one is meant.
function opening(text: string): string {
  const para = text.split(/\n\s*\n/).find(p => p.trim() !== '') ?? ''
  return shorten(para.replace(/^#+\s*/gm, ''), 200)
}

function quoteBlock(text: string): string {
  return `${text.trim().replace(/^/gm, '> ')}\n`
}

type Pick = { key: string; label: string; answer: string; isMain?: boolean }

function picksFor(point: Point): Pick[] {
  if (point.choices.length > 0) {
    return point.choices.map(c => ({
      key: c.label,
      label: `${c.label} · ${buttonText(c.text)}`,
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
  if (choice !== null) return `${choice[1]} · ${buttonText(choice[2] ?? '')}`
  return shorten(answer, 48)
}

// Told to Claude in every session that draws, so its questions come in the
// shape the buttons read. Without it Claude often asks through its own
// question box, which has none of these buttons.
const ASKING = [
  'This session shows answer buttons under your replies (the answer-buttons plugin).',
  'When you ask the user something in a reply, write each question as its own numbered line',
  'ending in "?" ("1. Merge the fix now?") or as a bold line ending in "?"',
  '("**Shall I send the draft?**"), with nothing after the "?" on that line: a reason goes on the line',
  'below, and a line that goes on after its "?" reads as a lead-in you answer yourself and gets no',
  'buttons. Put any options on their own lines right below it',
  '("A. Mountain at dawn", "B. Team photo") and mark the one you recommend with "(recommended)".',
  'Open each option with a short label of at most 40 characters that stands alone as the answer,',
  'then a colon and what it changes ("A. Yes, and delete: about 123 GB gone"): the button shows',
  'only the label, and a longer label is cut.',
  'Each closed question then gets Yes and No, or one button per option, plus Reply (an open question',
  'without options gets no buttons; questions in a quote or table never do), and the buttons stay',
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
        { id: 'answer-buttons:asking', text: ASKING, scope: 'session' },
      ],
    }
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const engine = await next(e)
    if (e.props.isSummary === true) return engine
    remember(e.requestId, e.props.text)

    const points = findPoints(e.props.text)
    const isDesktop = e.surface === 'desktop'
    if (points.length === 0 && !isDesktop) return engine

    const { Box, Button, Text } = $.ui.resolve(e)
    // Desktop: a quiet ↩ that shows while the pointer is over a reply without
    // question buttons (those have their own Reply). It sits at the bottom
    // right of the reply, laid over so nothing moves; one glyph, so it rarely
    // touches the words. (Past the right edge the app clips it away.) It puts the reply in the reply bar, as Reply in
    // the right-click menu does. (The app's own icon row under a reply takes
    // no additions from a mod.)
    const hoverReply = isDesktop && points.length === 0 && (
      <Box display="none" hover={{ display: 'flex' }} position="absolute" right={0} bottom={0}>
        <Button
          key={`${e.requestId}:reply-all`}
          plain
          dimColor
          label="Reply"
          onPress={() => update($, replyTo, () => opening(e.props.text))}
        >
          ↩
        </Button>
      </Box>
    )
    if (points.length === 0) {
      return (
        <Box key={`${e.requestId}:hover`} flexDirection="column">
          {engine}
          {hoverReply}
        </Box>
      )
    }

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
      // its buttons, so every row says which question it answers: the question
      // alone (its choices are the buttons), wrapped to two lines at most.
      if (tag === '' && points.length > 1) {
        return (
          <Box key={key} flexDirection="row" columnGap="sm">
            {tagBox}
            <Box flexDirection="column" flexShrink={1} gap="xs">
              <Text dimColor maxLines={2}>
                {point.question}
              </Text>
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
      <Box key={`${e.requestId}:hover`} flexDirection="column">
        {engine}
        <Box
          flexDirection="column"
          gap="sm"
          marginTop={1}
          marginLeft={e.surface === 'terminal' ? 2 : 0}
        >
          {points.map(row)}
        </Box>
        {hoverReply}
      </Box>
    )
  })

  // Desktop only. Right-click a reply: Reply puts it in the reply bar, and
  // each question in it gets a row of its own, so nothing needs selecting.
  // Right-click a selection: Reply puts that passage in the bar; Yes and No
  // answer it at once.
  on('ui.render', { component: 'ContextMenu' }, ($, e, next) => {
    if (e.props.link !== undefined || e.props.code !== undefined) return next(e)
    const selected = e.props.selection?.text?.trim() ?? ''
    const row = e.props.row
    const whole = row?.component === 'AssistantMessage' ? recent.get(row.requestId) : undefined
    const quote = selected !== '' ? selected : whole !== undefined ? opening(whole) : ''
    if (quote === '') return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const answer = (word: string) =>
      $.prompt.submit({
        text: `«${shorten(selected, 90)}»: ${word}`,
        asUser: true,
        consent: `Picked "${word}" for a selected passage from the menu`,
      })
    const questions = selected === '' && whole !== undefined ? findPoints(whole).slice(0, 6) : []

    return (
      <Box flexDirection="column">
        <Button key="fs-reply" onPress={() => update($, replyTo, () => quote)}>
          {selected !== '' ? 'Reply to this' : 'Reply'}{' '}
          <Text dimColor>Shows it above the message box</Text>
        </Button>
        {questions.map(point => {
          const tag = rowTag(point)
          return (
            <Button
              key={`fs-q:${point.id}`}
              onPress={() => $.prompt.fill({ text: replyDraft(point), mode: 'replace' })}
            >
              {tag === '' ? 'Reply to the question' : `Reply to ${tag}`}{' '}
              <Text dimColor>{shorten(point.quote, 60)}</Text>
            </Button>
          )
        })}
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

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const quote = await read($, replyTo)
    if (quote === null || e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      // ✕ pinned top right, with room kept free for it, so a narrow window
      // that wraps the title and the passage never pushes it down.
      <Box flexDirection="column" paddingRight={4}>
        <Box flexDirection="row" flexWrap="wrap" columnGap="sm">
          <Text bold>Reply to Claude</Text>
          <Text dimColor>{shorten(quote, 80)}</Text>
        </Box>
        <Box position="absolute" top={0} right={0}>
          <Button key="fs-unreply" plain dimColor onPress={() => update($, replyTo, () => null)}>
            ✕
          </Button>
        </Box>
      </Box>
    )
  })

  // The next message the person sends carries the passage as a quote.
  on('prompt.submit', async ($, e, next) => {
    if (e.command !== undefined || e.isMeta === true || !BY_PERSON.has(e.origin.kind)) return next(e)
    const quote = await read($, replyTo)
    if (quote === null) return next(e)
    await update($, replyTo, () => null)
    const text = `${quoteBlock(quote)}
${e.text}`
    sending = { text, quote }
    return next({ ...e, text })
  })

  // The row that stores the reply just sent: keep its quote under its id.
  on('session.append', { door: 'prompt' }, async ($, e, next) => {
    const stored = await next(e)
    const reply = sending
    if (reply === null || stored.deny !== undefined) return stored
    const said = e.message.content.map(b => (b.type === 'text' ? b.text : '')).join('')
    if (said.trim() !== reply.text.trim()) return stored
    sending = null
    await update(
      $,
      quoted,
      all => ({ ...Object.fromEntries(Object.entries(all).slice(-99)), [stored.uuid]: reply.quote }),
      { lasts: 'transcript' },
    )
    return stored
  })

  // A message sent as a reply shows what it replied to, dim, above the bubble.
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const engine = await next(e)
    if (!BY_PERSON.has(e.props.origin.kind)) return engine
    // A queued message is drawn from the sent text, quote included.
    if (e.props.text.trimStart().startsWith('>')) return engine
    const quote = (await read($, quoted))[e.requestId]
    if (quote === undefined) return engine
    const { Box, Text } = $.ui.resolve(e)
    return (
      // Only the ↩ line is pushed right; the bubble keeps the full width the
      // app gives it (aligning the column squeezed it to its narrowest).
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent={e.surface === 'terminal' ? 'flex-start' : 'flex-end'}>
          <Text dimColor>↩ {shorten(quote, 90)}</Text>
        </Box>
        {engine}
      </Box>
    )
  })
}
