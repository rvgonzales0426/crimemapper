// Crime Mapper response-time timer. Paste into the browser console (F12) once per page load.
//   perf.task('Load dashboard')        arm a task; the timer starts at your NEXT click
//   perf.task('Ask AI', 'case-assistant')  optional 2nd arg: stop as soon as a request whose URL contains it finishes
//   perf.results()                     Runs / Mean / SD / Max per task (seconds) -> Table 7
//   perf.requests()                    the same per API endpoint
//   copy(perf.csv())                   copy every timed run as CSV
//   perf.reset()                       clear everything
(() => {
  const QUIET_MS = 1500 // a task ends when no request has finished for this long
  const MAX_WAIT_MS = 120000 // give up if nothing finishes within 2 minutes of the click
  const runs = []
  const reqs = []
  let cur = null
  let timer = null

  const endpoint = (url) => url.split('?')[0].split('/').slice(-2).join('/')
  const sec = (ms) => +(ms / 1000).toFixed(3)

  function finish(reason) {
    clearTimeout(timer)
    if (!cur) return
    if (!cur.n) {
      console.warn(`⏱ ${cur.name}: no request finished (${reason}), run not recorded`)
    } else {
      const s = sec(cur.lastEnd - cur.t0)
      runs.push({ task: cur.name, run: runs.filter((r) => r.task === cur.name).length + 1, seconds: s, requests: cur.n, at: new Date().toISOString() })
      console.log(`⏱ ${cur.name} #${runs.at(-1).run}: ${s.toFixed(2)} s (${cur.n} request${cur.n > 1 ? 's' : ''})`)
    }
    cur = null
  }

  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      if (!['fetch', 'xmlhttprequest'].includes(e.initiatorType)) continue
      reqs.push({ endpoint: endpoint(e.name), seconds: sec(e.duration) })
      if (!cur || cur.t0 == null || e.startTime < cur.t0) continue
      cur.n++
      cur.lastEnd = Math.max(cur.lastEnd, e.responseEnd)
      clearTimeout(timer)
      if (cur.endOn && e.name.includes(cur.endOn)) finish('end request')
      else timer = setTimeout(() => finish('quiet'), QUIET_MS)
    }
  }).observe({ type: 'resource', buffered: true })

  // The clock starts on the click (or tap) that triggers the task.
  addEventListener(
    'pointerdown',
    () => {
      if (!cur || cur.t0 != null) return
      cur.t0 = performance.now()
      timer = setTimeout(() => finish('timeout'), MAX_WAIT_MS)
    },
    true
  )

  function stats(rows, key) {
    const groups = {}
    for (const r of rows) (groups[r[key]] ??= []).push(r.seconds)
    const out = {}
    for (const [k, xs] of Object.entries(groups)) {
      const n = xs.length
      const mean = xs.reduce((a, b) => a + b, 0) / n
      const sd = n > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0
      out[k] = { Runs: n, 'Mean (s)': +mean.toFixed(2), 'SD (s)': +sd.toFixed(2), 'Max (s)': +Math.max(...xs).toFixed(2) }
    }
    return out
  }

  window.perf = {
    task(name, endOn = null) {
      if (cur) finish('replaced')
      cur = { name, endOn, t0: null, lastEnd: 0, n: 0 }
      console.log(`⏱ armed "${name}". Click to start.`)
    },
    results: () => console.table(stats(runs, 'task')),
    requests: () => console.table(stats(reqs, 'endpoint')),
    csv: () => ['task,run,seconds,requests,at', ...runs.map((r) => `"${r.task}",${r.run},${r.seconds},${r.requests},${r.at}`)].join('\n'),
    reset() {
      runs.length = 0
      reqs.length = 0
      cur = null
      clearTimeout(timer)
    },
    data: () => ({ runs: [...runs], reqs: [...reqs] }),
  }
  console.log('⏱ perf timer ready: perf.task("name"), then click.')
})()
