// SIGUSR2 to the server prints where each busy process is.
import { Session } from 'node:inspector';

export function stacksOnSignal(): void {
  process.on('SIGUSR2', () => {
    const s = new Session(); s.connect(); const names = new Map<string, string>(); let id = 0;
    const tell = (sessionId: string, method: string) => s.post('NodeWorker.sendMessageToWorker' as any, { sessionId, message: JSON.stringify({ id: ++id, method }) } as any, () => {});
    s.on('NodeWorker.attachedToWorker' as any, (m: any) => { const { sessionId, workerInfo } = m.params; names.set(sessionId, workerInfo.title); tell(sessionId, 'Debugger.enable'); tell(sessionId, 'Debugger.pause'); });
    s.on('NodeWorker.receivedMessageFromWorker' as any, (m: any) => {
      const { sessionId, message } = m.params; const r = JSON.parse(message); if (r.method !== 'Debugger.paused') return;
      if (r.params.callFrames[0]?.functionName !== 'sleep') process.stderr.write(`STACK of ${names.get(sessionId)}\n${r.params.callFrames.map((f: any) => `    ${f.functionName || '(anonymous)'} :${f.location.lineNumber + 1}`).join('\n')}\n`); tell(sessionId, 'Debugger.resume');
    });
    s.post('NodeWorker.enable' as any, { waitForDebuggerOnStart: false } as any, () => {}); setTimeout(() => s.disconnect(), 6000);
  });
}
