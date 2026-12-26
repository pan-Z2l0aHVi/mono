import { defineBatchQueue } from '@greypan/js-kit'

const queue = defineBatchQueue<number, string>({
  mode: 'result',
  schedule: { mode: 'delay', ms: 50 },
  maxBatchSize: 100,
  maxInFlight: 1,
  onBatch: items => items.map(String)
}).make()

const results = Promise.all([queue.enqueue(1), queue.enqueue(2)])
void results.then(console.log)
