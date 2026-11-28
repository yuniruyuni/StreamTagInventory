import { context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";

let exporter: InMemorySpanExporter | null = null;

/**
 * 終えたスパンを手元に溜める送り先を、プロセスに 1 つだけ据える。
 *
 * OTel の global は一度しか差し替えられない (2 回目以降は黙って無視される)。
 * テストファイルごとに据え直すと、後のファイルのスパンが前のファイルの
 * 送り先へ流れて見つからなくなるので、ここで共有する。各テストの前に
 * `reset()` で空にしてから使うこと。
 */
export function memorySpans(): InMemorySpanExporter {
  if (exporter) return exporter;
  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable(),
  );
  exporter = new InMemorySpanExporter();
  trace.setGlobalTracerProvider(
    new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    }),
  );
  return exporter;
}
