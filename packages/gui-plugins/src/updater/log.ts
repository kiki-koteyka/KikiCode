import { inspect } from "node:util"
import { Effect, Layer, Logger, Option, References, Schema } from "effect"

type LogLevel = "debug" | "info" | "warn" | "error"

type LogFields = Readonly<Record<string, string>>

const stringValue = Schema.decodeUnknownOption(Schema.String)

/** Services for running the updater's effects: every log goes to the desktop log file, debug included. */
export function logContext(log: (level: LogLevel, message: string, data?: LogFields) => void) {
  const logger = Logger.make((options) => {
    const parts = Array.isArray(options.message) ? options.message : [options.message]
    const [message, ...details] = parts
    const line = Option.getOrElse(stringValue(message), () => inspect(message, { breakLength: Infinity, depth: 4 }))
    let data: LogFields | undefined

    if (details.length > 0) {
      data = { details: details.map((detail) => inspect(detail, { breakLength: Infinity, depth: 4 })).join(" ") }
    }

    log(levelOf(options.logLevel), line, data)
  })

  return Effect.runSync(
    Effect.context<never>().pipe(
      Effect.provide(
        Layer.merge(
          Logger.layer([logger], { mergeWithExisting: false }),
          Layer.succeed(References.MinimumLogLevel, "All"),
        ),
      ),
    ),
  )
}

function levelOf(logLevel: string): LogLevel {
  switch (logLevel) {
    case "Trace":
    case "Debug":
      return "debug"
    case "Warn":
      return "warn"
    case "Error":
    case "Fatal":
      return "error"
    default:
      return "info"
  }
}
