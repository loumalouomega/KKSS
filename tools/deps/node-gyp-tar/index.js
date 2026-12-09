'use strict'
// tar 8 with the streaming extract() form node-gyp still uses; see README.md.
const tar = require('tar')
const { Writable } = require('node:stream')

function streamingExtract (options) {
  const queue = []
  let ended = false
  let wake = null
  const signal = () => {
    const w = wake
    wake = null
    if (w) w()
  }
  const input = {
    async * [Symbol.asyncIterator] () {
      for (;;) {
        if (queue.length) {
          // Ack before yielding: tar 8 may stop iterating mid-way (it reads
          // the head for codec detection), and a callback left after the
          // yield would then never run and stall the writer.
          const [chunk, callback] = queue.shift()
          callback()
          yield chunk
        } else if (ended) {
          return
        } else {
          await new Promise((resolve) => { wake = resolve })
        }
      }
    }
  }
  let done
  const sink = new Writable({
    write (chunk, _encoding, callback) {
      queue.push([chunk, callback])
      signal()
    },
    final (callback) {
      ended = true
      signal()
      done.then(() => callback(), callback)
    },
    destroy (err, callback) {
      ended = true
      signal()
      callback(err)
    }
  })
  done = tar.extract({ ...options, input })
  done.catch((err) => sink.destroy(err))
  return sink
}

function extract (options, files) {
  if (options && (options.file !== undefined || options.f !== undefined || options.input !== undefined)) {
    return tar.extract(options, files)
  }
  if (files && files.length) throw new TypeError('streaming extract does not take a file list')
  return streamingExtract(options || {})
}

module.exports = { ...tar, extract, x: extract }
