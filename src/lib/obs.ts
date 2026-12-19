/**
 * Minimal OBS WebSocket v5 client (OBS 28+ has the server built in: Tools → WebSocket Server Settings).
 * Used by the deck page on the PC; the Deck helper has its own copy in Python.
 * Browsers allow ws://127.0.0.1 from https pages (it's a secure context); Chrome may ask once
 * for "local network access".
 */
import type { Action, DeckState } from './deck';

type Obs = NonNullable<DeckState['obs']>;

async function sha256b64(s: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return btoa(String.fromCharCode(...new Uint8Array(h)));
}

export class ObsClient {
  private ws: WebSocket | null = null;
  private reqs = new Map<string, { res: (d: any) => void; rej: (e: Error) => void }>();
  private seq = 0;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  state: Obs = { connected: false };
  error = '';
  onState: (s: Obs) => void = () => {};
  onError: (e: string) => void = () => {};

  constructor(private port: number, private password: string) { this.open(); }

  private emit(patch: Partial<Obs>) { this.state = { ...this.state, ...patch }; this.onState(this.state); }
  private fail(msg: string) { this.error = msg; this.onError(msg); }

  private open() {
    if (this.stopped) return;
    let ws: WebSocket;
    try { ws = new WebSocket(`ws://127.0.0.1:${this.port}`, 'obswebsocket.json'); } catch { this.fail('Could not reach OBS.'); return; }
    this.ws = ws;
    ws.onmessage = async (e) => {
      const m = JSON.parse(e.data);
      if (m.op === 0) {
        const d: any = { rpcVersion: 1, eventSubscriptions: 1 | 4 | 8 | 64 };
        const auth = m.d.authentication;
        if (auth) {
          if (!this.password) { this.fail('OBS needs its WebSocket password.'); ws.close(); this.stopped = true; return; }
          d.authentication = await sha256b64((await sha256b64(this.password + auth.salt)) + auth.challenge);
        }
        ws.send(JSON.stringify({ op: 1, d }));
      } else if (m.op === 2) {
        this.error = '';
        this.onError('');
        await this.refresh();
      } else if (m.op === 7) {
        const r = this.reqs.get(m.d.requestId);
        if (!r) return;
        this.reqs.delete(m.d.requestId);
        if (m.d.requestStatus?.result) r.res(m.d.responseData || {});
        else r.rej(new Error(m.d.requestStatus?.comment || `OBS refused (${m.d.requestStatus?.code})`));
      } else if (m.op === 5) {
        this.event(m.d.eventType, m.d.eventData || {});
      }
    };
    ws.onclose = (e) => {
      const was = this.state.connected;
      this.ws = null;
      for (const r of this.reqs.values()) r.rej(new Error('OBS disconnected'));
      this.reqs.clear();
      if (e.code === 4009) { this.fail('Wrong OBS WebSocket password.'); this.stopped = true; }
      if (was) this.emit({ connected: false, streaming: false, recording: false });
      if (!this.stopped) this.timer = setTimeout(() => this.open(), was ? 1500 : 5000);
    };
  }

  call<T = any>(requestType: string, requestData?: object): Promise<T> {
    return new Promise((res, rej) => {
      if (this.ws?.readyState !== 1) return rej(new Error('OBS isn\'t connected.'));
      const requestId = String(++this.seq);
      this.reqs.set(requestId, { res, rej });
      this.ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
      setTimeout(() => { if (this.reqs.has(requestId)) { this.reqs.delete(requestId); rej(new Error('OBS didn\'t answer.')); } }, 5000);
    });
  }

  private async refresh() {
    const [scene, scenes, inputs, stream, rec] = await Promise.all([
      this.call('GetCurrentProgramScene').catch(() => ({})),
      this.call('GetSceneList').catch(() => ({ scenes: [] })),
      this.call('GetInputList').catch(() => ({ inputs: [] })),
      this.call('GetStreamStatus').catch(() => ({})),
      this.call('GetRecordStatus').catch(() => ({})),
    ]);
    const inputNames: string[] = (inputs.inputs || []).map((i: any) => i.inputName);
    const muted: Record<string, boolean> = {};
    await Promise.all(inputNames.map((n) => this.call('GetInputMute', { inputName: n }).then((r) => { muted[n] = !!r.inputMuted; }).catch(() => {})));
    this.emit({
      connected: true,
      scene: scene.currentProgramSceneName || scene.sceneName,
      scenes: (scenes.scenes || []).map((s: any) => s.sceneName).reverse(),
      inputs: inputNames,
      muted,
      streaming: !!stream.outputActive,
      streamSince: stream.outputActive ? Date.now() - (stream.outputDuration || 0) : undefined,
      recording: !!rec.outputActive,
      recordSince: rec.outputActive ? Date.now() - (rec.outputDuration || 0) : undefined,
    });
  }

  private event(type: string, d: any) {
    switch (type) {
      case 'CurrentProgramSceneChanged': this.emit({ scene: d.sceneName }); break;
      case 'StreamStateChanged': if (d.outputState === 'OBS_WEBSOCKET_OUTPUT_STARTED' || d.outputState === 'OBS_WEBSOCKET_OUTPUT_STOPPED') this.emit({ streaming: !!d.outputActive, streamSince: d.outputActive ? Date.now() : undefined }); break;
      case 'RecordStateChanged': if (d.outputState === 'OBS_WEBSOCKET_OUTPUT_STARTED' || d.outputState === 'OBS_WEBSOCKET_OUTPUT_STOPPED') this.emit({ recording: !!d.outputActive, recordSince: d.outputActive ? Date.now() : undefined }); break;
      case 'InputMuteStateChanged': this.emit({ muted: { ...(this.state.muted || {}), [d.inputName]: !!d.inputMuted } }); break;
      case 'SceneListChanged': case 'SceneCreated': case 'SceneRemoved': case 'SceneNameChanged':
      case 'InputCreated': case 'InputRemoved': case 'InputNameChanged': this.refresh(); break;
    }
  }

  async run(a: Action) {
    switch (a.kind) {
      case 'obs.scene': if (!a.scene) throw new Error('Pick a scene for this button.'); await this.call('SetCurrentProgramScene', { sceneName: a.scene }); break;
      case 'obs.stream': await this.call('ToggleStream'); break;
      case 'obs.record': await this.call('ToggleRecord'); break;
      case 'obs.replay':
        try { await this.call('SaveReplayBuffer'); } catch { throw new Error('Turn on the Replay Buffer in OBS first.'); }
        break;
      case 'obs.mute': if (!a.input) throw new Error('Pick a source for this button.'); await this.call('ToggleInputMute', { inputName: a.input }); break;
      default: throw new Error('Not an OBS action.');
    }
  }

  close() { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.ws?.close(); }
}
