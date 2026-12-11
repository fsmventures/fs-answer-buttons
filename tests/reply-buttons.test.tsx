import { expect, test } from 'claude-code/testing'

import { buttonText, findPoints, isYesNo, rowTag } from '../hooks/points'

const REPLY = [
  '**Three things need you**',
  '',
  '1. Merge the upload fix now (PR 1196)?',
  '2. Send the draft to the client today?',
  '3. Desk setup ABC-614: which kit should we buy?',
  '   A. Starter set, about USD 31',
  '   B. Full set with a lamp, about USD 82',
  '   C. Nothing for now',
  '',
  'The rest is done and needs nothing.',
].join('\n')

const MESSAGE = {
  plugin: 'answer-buttons',
  component: 'AssistantMessage',
  requestId: 'msg-1',
  props: { text: REPLY, isFirstOfReply: true },
} as const

test('the parser finds the three points and their options', () => {
  const points = findPoints(REPLY)
  expect(points.map(p => p.ref)).toEqual(['1', '2', 'ABC-614'])
  expect(points[2]?.choices.map(c => c.label)).toEqual(['A', 'B', 'C'])
  expect(points[0]?.choices).toEqual([])
})

test('statements, code and lists without a question get no buttons', () => {
  expect(findPoints('1. Done.\n2. Merged.\n\n```\n1. what?\n```')).toEqual([])
  expect(findPoints('**Shall I send it?**').map(p => p.id)).toEqual(['Q1'])
  expect(findPoints('1. Fixed the upload. Why? Because the key expired.')).toEqual([])
  expect(findPoints('2. Did I miss anything? No, all parts checked.')).toEqual([])
  expect(findPoints('1. He asked «Did you fix it?» and it is fixed.')).toEqual([])
})

test('the reviewer cases: sentences, far options, open questions, repeats', () => {
  const sentence = findPoints('**Shall I merge it?**\nA green run on main proves it.')
  expect(sentence[0]?.choices).toEqual([])
  expect(sentence[0]?.isYesNo).toBe(true)

  const far = findPoints('**Shall I merge it?**\n\nIt is green.\n\n## Appendix\nA. one\nB. two')
  expect(far[0]?.choices).toEqual([])

  expect(isYesNo('**Which one?**')).toBe(false)
  expect(isYesNo('**Merge now or wait for Monday?**')).toBe(false)
  // Quoted text is a draft for someone else: no buttons.
  expect(findPoints('> **Shall I send it?**').length).toBe(0)

  const loose = findPoints('**Which route?**\n\n1. Spare account (my pick): slow.\n\n2. Main account: fast.\n\n3. Queue: 17 days.')
  expect(loose[0]?.choices.map(c => c.label)).toEqual(['1', '2', '3'])

  const twice = findPoints('1. First?\n\ntext\n\n1. Again?')
  expect(twice.map(p => p.id)).toEqual(['1', '1b'])

  const refs = findPoints('**Which first?**\nA. ABC-614 kits\nB. XY-742 code')
  expect(refs[0]?.ref).toBe('Q1')
})

test('tap two points and reply to the third, on every surface', async ($, on) => {
  const sent: string[] = []
  const filled: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  for (const surface of ['desktop', 'mobile', 'terminal', 'vscode'] as const) {
    sent.length = 0
    filled.length = 0

    const ui = await $.ui.mount({ ...MESSAGE, requestId: `msg-${surface}`, surface })
    const id = `msg-${surface}`

    await ui.press({ key: `${id}#1:yes` })
    await ui.press({ key: `${id}#3:B` })
    await ui.press({ key: `${id}#2:reply` })

    expect(sent).toEqual([
      '1 «Merge the upload fix now (PR 1196)?»: yes',
      'ABC-614 «Desk setup ABC-614: which kit should we buy?»: B (Full set with a lamp, about USD 82)',
    ])
    expect(filled).toEqual(['2 «Send the draft to the client today?»: '])

    // The tapped points now show what was sent; the third keeps its buttons.
    // Each as its button read, beside its tag: "✓ Yes", "✓ B · ...".
    expect((await ui.find({ type: 'Text', text: /^✓ Yes$/ }))).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /^✓ B · \S/ }))).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /sent:/ }))).toBeUndefined()
    expect(await ui.find({ key: `${id}#2:yes` })).toBeDefined()
    expect(await ui.find({ key: `${id}#1:yes` })).toBeUndefined()

    // "Change" brings the buttons back.
    await ui.press({ key: `${id}#1:again` })
    expect(await ui.find({ key: `${id}#1:yes` })).toBeDefined()
    await ui.unmount()
  }
})

test('a reply with nothing to answer gets no answer buttons', async $ => {
  const ui = await $.ui.mount({
    ...MESSAGE,
    surface: 'terminal',
    props: { text: 'All done. The fix is live.', isFirstOfReply: true },
  })
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

test('right-click a passage: reply puts it in the reply bar, yes sends at once', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const menu = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'ContextMenu',
    props: { selection: { text: 'Move the reminder to Monday' } },
  })
  await menu.press({ key: 'fs-yes' })
  expect(sent).toEqual(['«Move the reminder to Monday»: yes'])
  await menu.press({ key: 'fs-reply' })
  await menu.unmount()

  const bar = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'AbovePrompt',
    // Only what the bar reads; the rest of the band's props do not matter here.
    props: { hasSurvey: false, isCollapsed: false, isWorking: false } as never,
  })
  expect(await bar.find({ type: 'Text', text: 'Reply to Claude' })).toBeDefined()
  expect(await bar.find({ type: 'Text', text: 'Move the reminder to Monday' })).toBeDefined()
  await bar.unmount()

  // The engine stores each prompt as a row; the mod keeps the quote by row id.
  const store = (uuid: string, text: string) =>
    $.session.append({
      message: { type: 'user', role: 'user', content: [{ type: 'text', text }] },
      door: 'prompt',
      origin: { kind: 'composer' },
      uuid,
    } as never)

  // The next message the person sends carries the passage, and the bar clears.
  await $.prompt.submit({ text: 'Make it Tuesday', origin: { kind: 'composer' } } as never)
  expect(sent[1]).toBe('> Move the reminder to Monday\n\nMake it Tuesday')
  await store('row-1', sent[1] ?? '')
  await $.prompt.submit({ text: 'Thanks', origin: { kind: 'composer' } } as never)
  expect(sent[2]).toBe('Thanks')
  await store('row-2', sent[2] ?? '')

  // A second reply with the same words, to another passage.
  const again = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'ContextMenu',
    props: { selection: { text: 'Book the meeting room' } },
  })
  await again.press({ key: 'fs-reply' })
  await again.unmount()
  await $.prompt.submit({ text: 'Make it Tuesday', origin: { kind: 'composer' } } as never)
  await store('row-3', sent[3] ?? '')

  // Each sent bubble shows what it replied to; other rows show nothing.
  const shows = async (requestId: string, text: string, kind = 'composer') => {
    const row = await $.ui.mount({
      plugin: 'answer-buttons',
      surface: 'desktop',
      component: 'UserMessage',
      requestId,
      props: { text, origin: { kind }, isExpanded: true } as never,
    })
    const monday = (await row.find({ type: 'Text', text: /^↩.*Monday/ })) !== undefined
    const room = (await row.find({ type: 'Text', text: /^↩.*room/ })) !== undefined
    await row.unmount()
    return monday ? 'Monday' : room ? 'room' : 'none'
  }
  expect(await shows('row-1', 'Make it Tuesday')).toBe('Monday')
  expect(await shows('row-3', 'Make it Tuesday')).toBe('room')
  expect(await shows('row-2', 'Thanks')).toBe('none')
  expect(await shows('row-9', 'A note from another session', 'peer')).toBe('none')
  // Drawn from the sent text (a queued message): the app shows the quote itself.
  expect(await shows('row-1', sent[1] ?? '')).toBe('none')
})

test('right-click a reply with nothing selected: reply to it, or to one of its questions', async ($, on) => {
  const filled: string[] = []
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  const reply = await $.ui.mount({ ...MESSAGE, requestId: 'msg-menu', surface: 'desktop' })
  const menu = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'ContextMenu',
    props: { row: { component: 'AssistantMessage', requestId: 'msg-menu' } },
  })
  expect(await menu.find({ key: 'fs-reply' })).toBeDefined()
  expect(await menu.find({ key: 'fs-yes' })).toBeUndefined()
  await menu.press({ key: 'fs-q:2' })
  expect(filled[0]).toMatch(/^2 «/)
  await menu.unmount()
  await reply.unmount()
})

test('a prompt that does not go through leaves the buttons in place', async ($, on) => {
  on('prompt.submit', () => ({ drop: 'refused in this test' }))
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-drop', surface: 'desktop' })
  await ui.press({ key: 'msg-drop#1:yes' })
  expect(await ui.find({ key: 'msg-drop#1:yes' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /✓/ })).toBeUndefined()
  await ui.unmount()
})

// How agents often write questions with their choices inline.
const INLINE_NUMBERS = [
  '**WEB-1542: where should the "Learn more" button sit?**',
  '1: P7, button top right (recommended) · 2: P6, button under the text · 3: P5, button under the list',
].join('\n')
const INLINE_LETTERS = [
  '**OPS-1544: top up the team account by about 300?**',
  'A: I top it up (recommended) · B: I pay both now with another card · C: I move both to another card for good',
].join('\n')

const shown = (text: string) =>
  findPoints(text).map(p => ({
    ref: p.ref,
    isYesNo: p.isYesNo,
    choices: p.choices.map(c => `${c.label} · ${c.text}${c.isRecommended === true ? ' *' : ''}`),
  }))

test('choices inline in the question line get one button each', () => {
  expect(shown('**Which name: 1 `acme-live`, 2 `acme-collab`?**')).toEqual([
    { ref: 'Q1', isYesNo: false, choices: ['1 · acme-live', '2 · acme-collab'] },
  ])
  expect(shown('**Release it: 1 yes, 2 no?**')[0]?.choices).toEqual(['1 · yes', '2 · no'])
  expect(shown('**Which one: A `alpha` / B "beta" or C gamma?**')[0]?.choices).toEqual([
    'A · alpha',
    'B · "beta"',
    'C · gamma',
  ])
})

test('choices on the line under the question, numbers or letters', () => {
  expect(shown(INLINE_NUMBERS)).toEqual([
    {
      ref: 'WEB-1542',
      isYesNo: false,
      choices: [
        '1 · P7, button top right *',
        '2 · P6, button under the text',
        '3 · P5, button under the list',
      ],
    },
  ])
  expect(shown(INLINE_LETTERS)).toEqual([
    {
      ref: 'OPS-1544',
      isYesNo: true,
      choices: [
        'A · I top it up *',
        'B · I pay both now with another card',
        'C · I move both to another card for good',
      ],
    },
  ])
  expect(shown('**Which name?**\n1. acme-live\n2. acme-collab')[0]?.choices).toEqual([
    '1 · acme-live',
    '2 · acme-collab',
  ])
})

test('open questions after a colon lead-in, also German, get no Yes/No', () => {
  expect(isYesNo('**Which name: tell me?**')).toBe(false)
  expect(isYesNo('**WEB-1542: where should it sit?**')).toBe(false)
  expect(isYesNo('**Welche Farbe: die alte?**')).toBe(false)
  expect(isYesNo('**ABC-9: wann soll es raus?**')).toBe(false)
})

test('a plain yes/no point and prose with numbers stay as they were', () => {
  expect(shown('2. Send it today?')).toEqual([{ ref: '2', isYesNo: true, choices: [] }])
  expect(findPoints('Version 1.88.2 is live since 10:16.')).toEqual([])
  // Numbered questions below each other stay separate points.
  expect(findPoints('**Two things?**\n1. Merge it?\n2. Send it?').map(p => p.id)).toEqual(['Q1', '1', '2'])
})

test('tapping a choice sends it as written; the recommended one is the main button', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const text = `**Which name: 1 \`acme-live\`, 2 \`acme-collab\`?**\n\n${INLINE_NUMBERS}\n\n\n${INLINE_LETTERS}`
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-c', surface: 'desktop', props: { text, isFirstOfReply: true } })
  expect(await ui.find({ key: 'msg-c#Q1:yes' })).toBeUndefined()
  expect((await ui.find({ key: 'msg-c#Q1:1' }))?.text).toBe('1 · acme-live')
  expect((await ui.find({ key: 'msg-c#Q2:1' }))?.props.variant).toBe('primary')
  expect((await ui.find({ key: 'msg-c#Q2:2' }))?.props.variant).toBeUndefined()
  expect(await ui.find({ key: 'msg-c#Q3:yes' })).toBeUndefined()
  await ui.press({ key: 'msg-c#Q1:2' })
  await ui.press({ key: 'msg-c#Q3:A' })
  expect(sent).toEqual([
    '«Which name: 1 acme-live, 2 acme-collab?»: 2 (acme-collab)',
    'OPS-1544 «OPS-1544: top up the team account by about 300?»: A (I top it up)',
  ])
  await ui.unmount()
})

test('each row is labelled with the number the reply shows, not its ticket id', () => {
  const tags = findPoints(
    ['1. Merge it now?', '2. WEB-212: publish the pricing page today?', '', '**Shall I send the draft?**'].join('\n'),
  ).map(rowTag)
  expect(tags).toEqual(['1', '2', ''])
})

test('desktop: every reply has a Reply that shows on hover; the terminal has none', async $ => {
  const plain = { ...MESSAGE, requestId: 'msg-plain', props: { text: 'All done. The fix is live.', isFirstOfReply: true } }
  const term = await $.ui.mount({ ...plain, surface: 'terminal' })
  expect(await term.find({ type: 'Button' })).toBeUndefined()
  await term.unmount()

  const desk = await $.ui.mount({ ...plain, surface: 'desktop' })
  await desk.press({ key: 'msg-plain:reply-all' })
  await desk.unmount()
  const bar = await $.ui.mount({
    plugin: 'answer-buttons',
    surface: 'desktop',
    component: 'AbovePrompt',
    // Only what the bar reads; the rest of the band's props do not matter here.
    props: { hasSurvey: false, isCollapsed: false, isWorking: false } as never,
  })
  expect(await bar.find({ type: 'Text', text: 'All done. The fix is live.' })).toBeDefined()
  await bar.unmount()
})

// The caption above a row repeated the whole line, choices and all, cut off
// mid-choice. It is the question alone now.
const TWO = [
  '**Set the build cache limit to 10,000 entries on all three machines: 1 yes (recommended), 2 not now?**',
  '',
  '**Also keep only your own 110 templates, the rest through the shared folder: 1 yes (recommended), 2 no, keep all 439 with 28 tags each?**',
].join('\n')

test('the caption is the question alone, in every shape the parser reads', () => {
  const captions = (text: string) => findPoints(text).map(p => p.question)
  expect(captions(TWO)).toEqual([
    'Set the build cache limit to 10,000 entries on all three machines',
    'Also keep only your own 110 templates, the rest through the shared folder',
  ])
  expect(captions('2. Send it: 1 today, 2 Monday?')).toEqual(['Send it'])
  expect(captions(INLINE_LETTERS)).toEqual(['OPS-1544: top up the team account by about 300?'])
  expect(captions('**Which name?**\n1. acme-live\n2. acme-collab')).toEqual(['Which name?'])
  expect(captions('**ABC-614: which kit: A starter, B full (recommended)?**')).toEqual(['ABC-614: which kit'])
  expect(captions('**Soll ich es senden: 1 ja (empfohlen), 2 nein?**')).toEqual(['Soll ich es senden'])
  expect(captions('**Merge it now (recommended)?**')).toEqual(['Merge it now?'])
  expect(captions('**Shall I send the draft?**')).toEqual(['Shall I send the draft?'])
})

test('the caption shows only the question; the buttons and the answer stay as they were', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-x', surface: 'desktop', props: { text: TWO, isFirstOfReply: true } })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
  expect(texts).toContain('Set the build cache limit to 10,000 entries on all three machines')
  expect(texts).toContain('Also keep only your own 110 templates, the rest through the shared folder')
  expect(texts.some(t => /1 yes|…/.test(t ?? ''))).toBe(false)
  expect((await ui.find({ key: 'msg-x#Q1:1' }))?.text).toBe('1 · yes')
  expect((await ui.find({ key: 'msg-x#Q1:1' }))?.props.variant).toBe('primary')
  expect((await ui.find({ key: 'msg-x#Q1:2' }))?.text).toBe('2 · not now')
  // What a tap sends is unchanged: the same quote as before.
  await ui.press({ key: 'msg-x#Q1:1' })
  expect(sent[0]).toMatch(/^«Set the build cache limit to 10,000 entries on all three machines: 1 yes .*»: 1 \(yes\)$/)
  await ui.unmount()

  // One question alone: the line right above already says it, so no caption.
  const one = await $.ui.mount({
    ...MESSAGE,
    requestId: 'msg-one',
    surface: 'desktop',
    props: { text: TWO.split('\n')[0] ?? '', isFirstOfReply: true },
  })
  expect(await one.find({ type: 'Text', text: /build cache/ })).toBeUndefined()
  expect(await one.find({ key: 'msg-one#Q1:1' })).toBeDefined()
  await one.unmount()
})

// 10 Dec: long choices were cut mid-phrase at 40 characters. A choice written
// "label: what it changes" shows its label; others are cut at a word.
const LONG = [
  '**Stop saving the queue?**',
  'A. Yes, and delete (recommended): about 123 GB gone, the 1.2 TB queue dropped, archive about 78 GB.',
  'B. Yes, but keep every file already saved: the queue is dropped, the archive stays at 201 GB.',
  'C. No, keep saving as now: it grows by about 1.3 GB a day.',
].join('\n')

test('a long choice shows its label before the colon, else a cut at a word', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-l', surface: 'desktop', props: { text: LONG, isFirstOfReply: true } })
  expect((await ui.find({ key: 'msg-l#Q1:A' }))?.text).toBe('A · Yes, and delete')
  expect((await ui.find({ key: 'msg-l#Q1:A' }))?.props.variant).toBe('primary')
  expect((await ui.find({ key: 'msg-l#Q1:B' }))?.text).toBe('B · Yes, but keep every file already saved')
  expect((await ui.find({ key: 'msg-l#Q1:C' }))?.text).toBe('C · No, keep saving as now')
  // The answer still carries the whole choice.
  await ui.press({ key: 'msg-l#Q1:C' })
  expect(sent).toEqual(['«Stop saving the queue?»: C (No, keep saving as now: it grows by about 1.3 GB a day)'])
  expect(await ui.find({ type: 'Text', text: '✓ C · No, keep saving as now' })).toBeDefined()
  await ui.unmount()

  // A short choice with a colon fits whole, as before.
  expect(buttonText('Main account: fast')).toBe('Main account: fast')
  // A long one without a colon is cut at a word, never mid-word.
  expect(buttonText('Move both cards to the other account for good and close the old one')).toBe(
    'Move both cards to the other account…',
  )
  // German, with the mark taken off first.
  const de = findPoints('**Archiv löschen?**\nA. Ja, löschen (empfohlen): etwa 123 GB frei, die Warteschlange fällt weg.')
  expect(de[0]?.choices[0]?.isRecommended).toBe(true)
  expect(buttonText(de[0]?.choices[0]?.text ?? '')).toBe('Ja, löschen')
  // A label of one short word says too little: cut at a word instead.
  expect(buttonText('Yes: about 123 GB gone, the 1.2 TB queue dropped, archive 78 GB')).toBe('Yes: about 123 GB gone, the 1.2 TB…')
})

// A reply that lists open points for someone else, then a draft e-mail with
// the same questions in a quote block. Nothing in it asks the reader.
const CONTENT = [
  'The supplier should answer four things before we order.',
  '',
  '1. **Delivery terms:** the contract names only the warehouse (clause 7.2), and our shop is not on that list. Which address do they deliver to, and can they confirm that in writing?',
  '2. **Pallets or boxes:** may they deliver on pallets, or should it come in boxes?',
  '3. **Missing parts** (out of stock or discontinued): what do they send instead, and do they still charge for it?',
  '4. **Price change on 1 July:** does the order date or the delivery date decide the price?',
  '',
  'A draft you could send as it is:',
  '',
  '> **Subject:** Order 590 – four questions',
  '>',
  '> Hello',
  '>',
  '> 1. Which address do you deliver to? Can you confirm that in writing?',
  '> 2. May you deliver on pallets, or should it come in boxes?',
  '> 3. What do you send for missing parts? Do you still charge for them?',
  '> 4. Does the order date or the delivery date decide the price?',
  '>',
  '> Kind regards',
  '',
  'Their answer to question 1 decides where we store the stock.',
].join('\n')

test('a list of open points and a quoted draft draw no rows at all', async $ => {
  expect(findPoints(CONTENT)).toEqual([])
  const ui = await $.ui.mount({ ...MESSAGE, requestId: 'msg-c2', surface: 'desktop', props: { text: CONTENT, isFirstOfReply: true } })
  // Only the hover ↩ for the whole reply, as under any reply without questions.
  expect((await ui.findAll({ type: 'Button' })).map(b => b.props.key)).toEqual(['msg-c2:reply-all'])
  await ui.unmount()
})

test('real questions keep their rows; open questions without choices get none', () => {
  const three = [
    'Three things before Friday.',
    '',
    '1. Which photo goes on the start page?',
    '   A. Mountain at dawn (recommended)',
    '   B. Team photo',
    '2. Which colour for the button?',
    '   A. Green',
    '   B. Black',
    '3. Who signs the offer?',
    '   A. You',
    '   B. Me',
  ].join('\n')
  expect(findPoints(three).map(p => `${p.id}:${p.choices.map(c => c.label).join('')}`)).toEqual(['1:AB', '2:AB', '3:AB'])

  const closed = 'The fix is green and reviewed.\n\n**Shall I release it today?**'
  expect(findPoints(closed).map(p => [p.id, p.isYesNo])).toEqual([['Q1', true]])

  const open = [
    'Before I write the offer I need three things from you:',
    '',
    '1. Which budget did they name on the phone?',
    '2. When do they want to go live?',
    '3. Who is their contact for the content?',
  ].join('\n')
  expect(findPoints(open)).toEqual([])
})

// Markus, 11 Dec 2026: a reply that used his questions as bold lead-ins and
// answered each on the same line drew "2 Yes No" under item 2 (item 1 drew
// none only because "Dumbledore or the Sorting Hat" read as "this or that?").
const ANSWERED_LEAD_INS = [
  'The problem as I take it: a stranger\'s issue must never sit unseen. I\'m setting that up now.',
  '',
  '**1. Is Dumbledore or the Sorting Hat watching today?** Not that I know of. A helper is checking the desks and the scheduled jobs, and I bring you what it finds.',
  '',
  '**2. Do you get e-mails?** By default GitHub e-mails the owner of a repository about new issues and pull requests. Whether that is switched on for you, and which address it goes to, is part of the same check.',
  '',
  '**3. The watch, being set up on the Mac Studio**',
  '',
  '- **When:** hourly between 07:00 and 20:00, plus once at 07:00 for the night.',
  '- **Security reports** reach you at once.',
  '',
  'Blind spot: what a stranger writes in an issue can be an attempt to steer an agent.',
  '',
  "**Up next:** what watches today, how GitHub's e-mails are set for you, and the watch after its first real run.",
].join('\n')

test('a question answered on its own line is a lead-in: no buttons', () => {
  expect(findPoints(ANSWERED_LEAD_INS)).toEqual([])
  // Text after the "?" on the same line, bold or not, numbered or not.
  expect(findPoints('**Do you get e-mails?** By default GitHub e-mails you.')).toEqual([])
  expect(findPoints('2. Do you get e-mails? By default GitHub e-mails you.')).toEqual([])
  expect(findPoints('1. Merge the fix now? It is green and reviewed.')).toEqual([])
  expect(findPoints('**Shall I send it?** Yes, it went out at 9.')).toEqual([])
})

test('real questions keep their buttons next to answered lead-ins', () => {
  const mixed = [
    '**1. Do you get e-mails?** Yes, at the main address.',
    '',
    '2. Merge the fix now?',
    '',
    '**Shall I send the draft?**',
    '',
    '**Which route?**',
    'A. Spare account (recommended)',
    'B. Main account',
  ].join('\n')
  const points = findPoints(mixed)
  expect(points.map(p => p.id)).toEqual(['2', 'Q1', 'Q2'])
  expect(points[2]?.choices.map(c => c.label)).toEqual(['A', 'B'])
  // A closing "(recommended)" or bracket after the "?" still asks.
  expect(findPoints('**Merge it now? (recommended)**').length).toBe(1)
  expect(findPoints('1. Merge it now? (PR 12)').length).toBe(1)
})

test('neighbours: a reason below asks, headings, quotes, tables and code never do', () => {
  // A question line with its reason or context on the next line still asks.
  const below = findPoints('**Shall I merge it?**\nIt is green and reviewed.')
  expect(below.map(p => p.isYesNo)).toEqual([true])
  expect(findPoints('1. Merge the fix now?\nIt is green and reviewed.').length).toBe(1)
  // A heading that ends in "?" titles a section.
  expect(findPoints('## Do you get e-mails?\nBy default GitHub e-mails you.')).toEqual([])
  expect(findPoints('### 2. Is it watched?')).toEqual([])
  // Quoted, tabled or fenced questions are text for someone else.
  expect(findPoints('> **Shall I send it?**\n> 1. Merge it?')).toEqual([])
  expect(findPoints('| 1. Merge it? | yes |')).toEqual([])
  expect(findPoints('```\n**Shall I send it?**\n```')).toEqual([])
})
