import { useLayoutEffect, type RefObject } from 'react'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const ease = (x: number) => x * x * (3 - 2 * x)

/**
 * Everything that follows the scroll position:
 * a progress line, a sticky bar, the nav highlight, the "how it works" steps,
 * a path that draws as it crosses the screen, a number that counts up once,
 * and content that eases in slowly as it travels up the screen.
 * It works on the DOM inside `root` and leaves React's markup alone.
 * With reduced motion on, only the progress line, the bar and the nav highlight remain.
 */
export function useScrollEffects(root: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const qa = <T extends HTMLElement | SVGElement = HTMLElement>(s: string) =>
      [...el.querySelectorAll<T>(s)]
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const desk = matchMedia('(min-width:1001px)')
    const undo: (() => void)[] = []
    el.classList.toggle('rm', reduce)

    const bar = el.querySelector<HTMLElement>('.bar')!
    const progress = el.querySelector<HTMLElement>('.progress')!
    const pick = el.querySelector<SVGPathElement>('.pick')
    const liveBox = pick?.closest('.diagram')

    // content that eases in, and the words of each lead paragraph
    const blocks = reduce
      ? []
      : qa(
          'section:not(.hero) h2, #why .big, #why .big + p, #why .row, #cmp > *, #how .steps li, #live .svc, #live .notes li, .close .row, footer p',
        ).map((n, i) => ({ n, off: (i % 3) * 0.03 }))
    const leads = reduce
      ? []
      : qa('[data-words]').map((p) => ({ p, spans: [...p.querySelectorAll<HTMLElement>('span')] }))

    const reveal = (vh: number, y: number, maxY: number) => {
      // whatever sits at the very end of the page is fully shown by the time you get there
      const atEnd = clamp01(1 - (maxY - y) / 160)
      for (const { n, off } of blocks) {
        const top = n.getBoundingClientRect().top
        // the point on screen where it should be fully shown; content near the end can only get so high
        const end = Math.max(vh * 0.6, top + y - maxY)
        const p = Math.max(
          atEnd,
          ease(clamp01((vh * (0.98 - off) - top) / Math.max(160, vh * (0.98 - off) - end))),
        )
        n.style.opacity = (0.08 + 0.92 * p).toFixed(3)
        n.style.transform = p >= 1 ? '' : `translateY(${((1 - p) * 28).toFixed(1)}px)`
      }
      for (const { p, spans } of leads) {
        const top = p.getBoundingClientRect().top
        const end = Math.max(vh * 0.45, top + y - maxY)
        const q = Math.max(atEnd, clamp01((vh * 0.9 - top) / Math.max(160, vh * 0.9 - end)))
        const N = spans.length
        spans.forEach((s, i) => (s.style.opacity = (0.16 + 0.84 * clamp01(q * (N + 6) - i)).toFixed(3)))
      }
    }

    let ticking = false
    const onScroll = () => {
      if (ticking) return
      ticking = true
      requestAnimationFrame(() => {
        ticking = false
        const y = window.scrollY
        const vh = innerHeight
        const maxY = document.documentElement.scrollHeight - vh
        progress.style.transform = `scaleX(${maxY > 0 ? Math.min(1, y / maxY).toFixed(4) : 0})`
        bar.classList.toggle('scrolled', y > 480)
        if (!reduce && pick && liveBox) {
          // the chosen path is drawn as the diagram crosses the screen
          const r = liveBox.getBoundingClientRect()
          const p = clamp01((vh * 0.85 - r.top) / (vh * 0.5))
          pick.style.strokeDasharray = '1'
          pick.style.strokeDashoffset = String(1 - p)
          pick.style.opacity = p > 0 ? '1' : '0'
        }
        reveal(vh, y, maxY)
      })
    }
    addEventListener('scroll', onScroll, { passive: true })
    addEventListener('resize', onScroll)
    undo.push(() => {
      removeEventListener('scroll', onScroll)
      removeEventListener('resize', onScroll)
    })
    onScroll()

    // the diagram follows the step that is in the middle of the screen
    const steps = qa('.steps li')
    const svg = el.querySelector<SVGElement>('.how-svg')
    let cur = 1
    const apply = () => {
      const n = reduce || !desk.matches ? 3 : cur
      if (svg) svg.dataset.step = String(n)
      steps.forEach((li, i) => li.classList.toggle('on', desk.matches && !reduce && i === n - 1))
    }
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (es) =>
          es.forEach((e) => {
            if (e.isIntersecting) {
              cur = Number((e.target as HTMLElement).dataset.n)
              apply()
            }
          }),
        { rootMargin: '-40% 0px -50% 0px' },
      )
      steps.forEach((li) => io.observe(li))
      undo.push(() => io.disconnect())
    } else cur = 3
    desk.addEventListener('change', apply)
    undo.push(() => desk.removeEventListener('change', apply))
    apply()

    // highlight the nav link of the section on screen
    if ('IntersectionObserver' in window) {
      const links = new Map(
        qa<HTMLAnchorElement>('.top nav a[href^="#"]').map((a) => [a.getAttribute('href')!.slice(1), a]),
      )
      const io = new IntersectionObserver(
        (es) =>
          es.forEach((e) => {
            if (!e.isIntersecting) return
            links.forEach((a, id) => {
              if (id === e.target.id) a.setAttribute('aria-current', 'true')
              else a.removeAttribute('aria-current')
            })
          }),
        { rootMargin: '-35% 0px -60% 0px' },
      )
      qa('main > section').forEach((s) => io.observe(s))
      undo.push(() => io.disconnect())
    }

    // once, when the problem section is on screen: the number counts up and the bars grow
    const num = el.querySelector<HTMLElement>('#why-num')
    const bars = qa('#cmp .meter i')
    const target = el.querySelector('#why .cols')
    if (!reduce && num && target && 'IntersectionObserver' in window) {
      const goal = Number(num.dataset.value)
      bars.forEach((b) => (b.style.width = '0'))
      if (num.firstChild) num.firstChild.nodeValue = '0%'
      let frame = 0
      const io = new IntersectionObserver(
        (es) =>
          es.forEach((e) => {
            if (!e.isIntersecting) return
            io.disconnect()
            bars.forEach((b) => (b.style.width = b.dataset.w ?? ''))
            const t0 = performance.now()
            const step = (t: number) => {
              const k = Math.min(1, (t - t0) / 1100)
              if (num.firstChild) num.firstChild.nodeValue = `${Math.round(goal * (1 - Math.pow(1 - k, 3)))}%`
              if (k < 1) frame = requestAnimationFrame(step)
            }
            frame = requestAnimationFrame(step)
          }),
        { threshold: 0.5 },
      )
      io.observe(target)
      undo.push(() => {
        io.disconnect()
        cancelAnimationFrame(frame)
        // React renders the final numbers, so put them back if the effect is torn down
        if (num.firstChild) num.firstChild.nodeValue = `${goal}%`
        bars.forEach((b) => (b.style.width = b.dataset.w ?? ''))
      })
    }

    return () => undo.forEach((f) => f())
  }, [root])
}
