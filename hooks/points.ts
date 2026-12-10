// Finds the answerable points in one block of an assistant reply.
//
// The convention it reads (how chats commonly write questions):
// - a numbered line that asks ("2. Send the draft today?"),
// - a question on its own bold line ("**Shall I send it?**"); never one in a
//   quote, code block or table, which is text for someone else,
// - either one followed, at most one blank line later, by lettered options on
//   their own lines ("A. Starter trio", "**B** Leave it", "- C: later"), or
//   numbered ones under a question that has no number of its own ("1. x"),
// - or with its choices inline, in the question after a colon ("Which name:
//   1 `x`, 2 `y`?") or on the next line ("A: Send it · B: Wait"), numbers or
//   letters in order, split by a comma, " · ", " / ", ";" or "or".
// A choice marked "(recommended)" becomes the main button.
// A ticket id in the question line (ABC-614, XY-742, B-12) becomes the reference
// the answer carries; else the line's number, else Q1, Q2, ...

export type Choice = { label: string; text: string; isRecommended?: boolean }
export type Point = {
  id: string
  ref: string
  quote: string
  // The question alone, for the caption above its row: without the choices
  // written inline after its colon and without "(recommended)".
  question: string
  choices: Choice[]
  // False for "which/what/how ...?" and "this or that?": no Yes/No for those.
  isYesNo: boolean
}

type Open = Point & { isNumbered: boolean }

// Quoted text and tables are drafts or material for someone else, never a
// question to the reader.
const QUOTED_LINE = /^\s*>/
const TABLE_LINE = /^\s*\|/
const NUMBERED = /^\s*(?:[-*]\s+)?(?:\*\*)?(\d{1,2})[.)](?:\*\*)?\s+(.+)$/
const BOLD_LINE = /^\s*\*\*(.+?)\*\*\s*$/
// The letter needs a mark of its own: "A.", "A)", "A:", "A -", "**A**", `A`.
// "A green run proves it." is a sentence, not option A.
const OPTION =
  /^\s*(?:[-*]\s+)?(?:\*\*([A-H])[.):]?\*\*|`([A-H])`|([A-H])\s?[.):—–-])\s*[.):—–-]?\s*(?:\*\*)?(.+)$/
// A numbered option line under an unnumbered question: "1. x", "2) y", "3: z".
const NUMBERED_OPTION = /^\s*(?:[-*]\s+)?(?:\*\*)?([1-9])[.):](?:\*\*)?\s+(.+)$/
const RECOMMENDED = /\s*\((?:recommended|empfohlen)\)/i
const BOARD_ID = /(?<![\w-])([A-Z]{1,4}-\d{1,6})\b/
const FENCE = /^\s*(```|~~~)/
const OPEN_WORDS =
  /^(?:which|what|when|how|where|who|whom|whose|why|welche[rsnm]?|was|wann|wie|wo|wer|warum|wieso|weshalb)\b/i
// Text right after the "?" that answers it: the line reports, it does not ask.
const ANSWER_AFTER =
  /^(?:no|yes|nothing|none|because|done|all|nein|ja|nichts|weil|erledigt|alles)\b/i

function plain(text: string): string {
  return text
    .replace(/`[^`]*`/g, m => m.slice(1, -1))
    .replace(/\*\*|__/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function unquoted(text: string): string {
  return plain(text).replace(
    /«[^»]*»|„[^“”]*[“”]|“[^”]*”|"[^"]*"/g,
    '',
  )
}

// A line asks when it ends with its own question mark, or when the question
// mark is followed by more that is not its answer ("Merge it? It is green.").
// One inside a quotation («Did you fix it?») does not count.
function asks(text: string): boolean {
  const t = unquoted(text).replace(/\s*\([^)]*\)\s*$/, '').trim()
  if (/\?$/.test(t)) return true
  const after = /\?\s+(\S.*)$/.exec(t)?.[1]
  return after !== undefined && /^[A-Z(]/.test(after) && !ANSWER_AFTER.test(after)
}

// "Which name: ..." and "ABC-614: which kit ...?" are both open: the open word
// may stand before the colon lead-in or right after it. Only the sentence that
// asks counts: "The law lists bodies (Art. 153c). Which basis ..., and can
// they confirm it?" opens with "Which", so it is open, compound or not.
export function isYesNo(text: string): boolean {
  const t = unquoted(text).replace(/^\d+[.)]\s*/, '')
  const upTo = t.slice(0, t.indexOf('?') + 1)
  const asked = upTo.split(/[.!]\s+(?=[A-ZÄÖÜ«"„(])/).pop() ?? upTo
  const lead = asked.replace(/^.*?:\s+(?=\S)/, '')
  const isOpen = OPEN_WORDS.test(asked) || OPEN_WORDS.test(lead)
  return !isOpen && !/\s(?:or|oder)\s/i.test(asked)
}

function choice(label: string, raw: string): Choice {
  const text = raw
    .replace(/[\s?.:,;·/]+$/, '')
    .replace(RECOMMENDED, '')
    .trim()
  return RECOMMENDED.test(raw) ? { label, text, isRecommended: true } : { label, text }
}

// Choices written in one line: "1 `x`, 2 `y`", "A: x · B: y", "1) x or 2) y".
// The first must open the line or follow a colon; the rest must follow a
// separator in order (2 after 1, B after A). Fewer than two is no list.
export function inlineChoices(line: string): Choice[] {
  return inlineList(plain(line)).choices
}

// The list and where it starts in the plain line: at the colon before its
// first choice, or 0 when the line is the list.
function inlineList(t: string): { choices: Choice[]; at: number } {
  const none = { choices: [], at: t.length }
  const first = /(?:^|:\s+)(?:\*\*)?([1A])(?:\*\*)?(?:[.):]\s*|\s+)(?=\S)/.exec(t)
  if (first === null) return none
  const isDigit = first[1] === '1'
  const labels: string[] = [first[1] as string]
  const starts: number[] = [first.index + first[0].length]
  const ends: number[] = []
  for (;;) {
    const n = labels.length
    const next = isDigit ? String(n + 1) : String.fromCharCode(65 + n)
    if (n >= 9) break
    const sep = new RegExp(
      `\\s*(?:,|;|\\s·|\\s/|\\s(?:or|oder))\\s+${next}(?:[.):]\\s*|\\s+)(?=\\S)`,
      'g',
    )
    sep.lastIndex = starts[n - 1] as number
    const m = sep.exec(t)
    if (m === null) break
    ends.push(m.index)
    labels.push(next)
    starts.push(m.index + m[0].length)
  }
  if (labels.length < 2) return none
  ends.push(t.length)
  return { choices: labels.map((label, i) => choice(label, t.slice(starts[i], ends[i]))), at: first.index }
}

// "Set the limit: 1 yes (recommended), 2 not now?" -> "Set the limit".
// A line that is all choices keeps its words.
export function questionOf(body: string): string {
  const t = plain(body)
  const asked = t
    .slice(0, inlineList(t).at)
    .replace(new RegExp(RECOMMENDED.source, 'gi'), '')
    .replace(/[\s:]+$/, '')
  return asked === '' ? t : asked
}

export function shorten(text: string, max: number): string {
  const t = plain(text)
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

// A choice's button text, at most `max` characters. A longer choice written
// as "label: what it changes" shows its label ("Yes, and delete"), when the
// label fits and says something (two words or six characters); else it is
// cut at a word, never mid-word. The answer still sends the whole choice.
export const BUTTON_MAX = 40
export function buttonText(text: string, max = BUTTON_MAX): string {
  const t = plain(text)
  if (t.length <= max) return t
  const colon = t.indexOf(':')
  const head = colon > 0 ? t.slice(0, colon).trim() : ''
  if (head !== '' && head.length <= max && (/\s/.test(head) || head.length >= 6)) return head
  const cut = t.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  const words = (space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:·/–—-]+$/, '')
  return `${words}…`
}

export function findPoints(markdown: string): Point[] {
  const points: Point[] = []
  let inFence = false
  let open: Open | undefined
  let blanks = 0
  let unnumbered = 0

  const close = () => {
    // A row needs something to tap: written choices, or Yes / No for a
    // closed question. An open question without choices is answered by
    // typing, so a list of them (a report's open points) draws nothing.
    if (open !== undefined && (open.choices.length > 0 || open.isYesNo)) {
      const { isNumbered: _n, ...point } = open
      points.push(point)
    }
    open = undefined
  }

  for (const raw of markdown.split('\n')) {
    if (FENCE.test(raw)) {
      inFence = !inFence
      close()
      continue
    }
    if (inFence) continue
    if (QUOTED_LINE.test(raw) || TABLE_LINE.test(raw)) {
      close()
      blanks = 0
      continue
    }
    const line = raw

    if (line.trim() === '') {
      blanks += 1
      // One blank line may sit between a question and its options; more ends it.
      if (blanks > 1) close()
      continue
    }
    blanks = 0

    if (open !== undefined) {
      // A whole list on the line under the question: "A: x · B: y · C: z".
      if (open.choices.length === 0) {
        const inline = inlineChoices(line)
        if (inline.length > 0) {
          open.choices = inline
          close()
          continue
        }
      }
      const n = open.choices.length
      const isDigits = n > 0 && /^\d$/.test(open.choices[0]?.label ?? '')
      const option = isDigits ? null : OPTION.exec(line)
      const label = option?.[1] ?? option?.[2] ?? option?.[3]
      // Options run A, B, C in order; one blank line between them is fine
      // (a loose list), text that is no option ends them.
      if (option !== null && label === String.fromCharCode(65 + n)) {
        open.choices.push(choice(label, plain(option[4] ?? '')))
        continue
      }
      // Numbered options only under a question without its own number, and
      // only lines that do not ask themselves.
      const numbered = open.isNumbered || (n > 0 && !isDigits) ? null : NUMBERED_OPTION.exec(line)
      if (numbered !== null && numbered[1] === String(n + 1) && !asks(numbered[2] ?? '')) {
        open.choices.push(choice(numbered[1], plain(numbered[2] ?? '')))
        continue
      }
      close()
    }

    const numbered = NUMBERED.exec(line)
    const bold = numbered === null ? BOLD_LINE.exec(line) : null
    const body = numbered?.[2] ?? bold?.[1]
    if (body !== undefined && asks(body)) {
      const id = numbered?.[1] ?? `Q${++unnumbered}`
      open = {
        id,
        ref: BOARD_ID.exec(body)?.[1] ?? id,
        quote: shorten(body, 90),
        question: questionOf(body),
        choices: inlineChoices(body),
        isYesNo: isYesNo(body),
        isNumbered: numbered !== null,
      }
      // Its choices are in the question itself: nothing below belongs to it.
      if (open.choices.length > 0) close()
    }
  }
  close()

  // Two lists in one block can both start at 1: keep both, as 1 and 1b.
  const seen = new Map<string, number>()
  return points.map(p => {
    const n = (seen.get(p.id) ?? 0) + 1
    seen.set(p.id, n)
    if (n === 1) return p
    const id = `${p.id}${String.fromCharCode(96 + n)}`
    return { ...p, id, ref: p.ref === p.id ? id : p.ref }
  })
}

function isBare(point: Point): boolean {
  return point.ref === point.id && /^Q\d+$/.test(point.id)
}

// The label in front of a row: the question's number as the reply shows it
// (a ticket id still goes out with the answer); none for a question without one.
export function rowTag(point: Point): string {
  return /^Q\d+$/.test(point.id) ? '' : point.id
}

// The message one tap sends: what it answers, then the answer.
export function answerText(point: Point, answer: string): string {
  const what = isBare(point)
    ? `«${point.quote}»`
    : `${point.ref} «${point.quote}»`
  return `${what}: ${answer}`
}

export function replyDraft(point: Point): string {
  return `${answerText(point, '').trimEnd()} `
}
