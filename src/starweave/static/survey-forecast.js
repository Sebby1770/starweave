// Fit the early samples once, then measure later windows at fixed times.
// Inputs have the same time and flux requirements as the full scan.
export function surveyForecast(time, flux, solver) {
  const split = time[0] + 0.65 * (time.at(-1) - time[0])
  const nTrain = time.findIndex((t) => t >= split)
  if (nTrain < 40 || time.length !== flux.length)
    throw new Error('The first 65% of the time span needs at least 40 paired samples.')
  const { best } = solver.scan(time.slice(0, nTrain), flux.slice(0, nTrain))
  const windows = []
  const result = { split, nTrain, nHold: time.length - nTrain, best, windows }
  if (!best.detected) return result

  // Even half-cycles are predictions and odd ones are controls. Limit the
  // flanks to a quarter period so neighboring windows never share samples.
  const { epoch, period, duration } = best
  const first = Math.ceil((2 * (split - epoch)) / period)
  const last = Math.floor((2 * (time.at(-1) - epoch)) / period)
  if (last - first + 1 > 2000)
    throw new Error('Too many forecast windows. Use a shorter time span.')
  const flank = Math.min(2.5 * duration, period / 4)
  let i = nTrain
  for (let k = first; k <= last; k++) {
    const center = epoch + (k * period) / 2
    let left = 0,
      inside = 0,
      right = 0,
      inSum = 0,
      outSum = 0
    while (i < time.length && time[i] < center + flank) {
      const offset = time[i] - center
      if (Math.abs(offset) <= duration / 2) {
        inSum += flux[i]
        inside++
      } else if (Math.abs(offset) >= duration && Math.abs(offset) < flank) {
        // Leave a gap between the box and each reference band.
        outSum += flux[i]
        if (offset < 0) left++
        else right++
      }
      i++
    }
    const covered = inside >= 2 && left > 0 && right > 0 && left + right >= 4
    const drop = covered ? 1 - inSum / inside / (outSum / (left + right)) : null
    windows.push({ center, control: k % 2 !== 0, left, inside, right, drop })
  }
  return result
}
