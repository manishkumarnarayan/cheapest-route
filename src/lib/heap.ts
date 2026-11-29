/** Binary min-heap. push and pop are O(log n). */
export class MinHeap<T> {
  private items: T[] = []
  private compare: (a: T, b: T) => number

  constructor(compare: (a: T, b: T) => number) {
    this.compare = compare
  }

  get size() {
    return this.items.length
  }

  push(item: T) {
    const a = this.items
    let i = a.push(item) - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (this.compare(a[i], a[parent]) >= 0) break
      ;[a[i], a[parent]] = [a[parent], a[i]]
      i = parent
    }
  }

  pop(): T | undefined {
    const a = this.items
    const top = a[0]
    const last = a.pop()
    if (a.length === 0 || last === undefined) return top
    a[0] = last
    let i = 0
    for (;;) {
      const left = 2 * i + 1
      const right = left + 1
      let smallest = i
      if (left < a.length && this.compare(a[left], a[smallest]) < 0) smallest = left
      if (right < a.length && this.compare(a[right], a[smallest]) < 0) smallest = right
      if (smallest === i) return top
      ;[a[i], a[smallest]] = [a[smallest], a[i]]
      i = smallest
    }
  }
}
