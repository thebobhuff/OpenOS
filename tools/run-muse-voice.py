"""Run the pinned Muse SDK with a local Galaxy OS voice-note endpoint."""

import asyncio
import base64
import binascii
import io
import json
import logging
import os
import re
import signal
import wave
from pathlib import Path

from musegadget import config, identity
from musegadget.executor import Account, Executor
from musegadget.link_client import DeviceDescription
from musegadget.service import Service

MAX_WAV = 44 + 24_000 * 2 * 20


def voice_wav(encoded):
    if not isinstance(encoded, str) or len(encoded) > ((MAX_WAV + 2) // 3) * 4:
        raise ValueError("Invalid voice note")
    try:
        wav = base64.b64decode(encoded, validate=True)
        with wave.open(io.BytesIO(wav), "rb") as audio:
            frames = audio.getnframes()
            if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 24_000):
                raise ValueError("Unsupported audio format")
            if not 0 < frames <= 480_000 or len(audio.readframes(frames)) != 2 * frames:
                raise ValueError("Invalid audio size")
    except (binascii.Error, EOFError, wave.Error) as exc:
        raise ValueError("Invalid WAV audio") from exc
    if len(wav) > MAX_WAV:
        raise ValueError("Invalid voice note")
    return wav


class WatchMuse(Service):
    def describe(self):
        return DeviceDescription(
            node_id=self.identity.node_id, display_name="Galaxy OS", version="0.1.0",
            commands={}, model_id="galaxy-os-watch", model_name="Galaxy OS Watch",
        )

    def run_command(self, name, params, timeout_ms=None):
        return {"ok": False, "error": "This gadget supports conversation only."}

    async def _local_request(self, line):
        request = json.loads(line)
        operation = request.get("op") if isinstance(request, dict) else None
        if operation not in ("galaxy_voice_status", "galaxy_voice"):
            return await super()._local_request(line)
        session = self._current
        ready = session is not None and session.registered_at is not None
        if operation == "galaxy_voice_status":
            return {"voice": "ready" if ready else "offline"}
        if not ready:
            return {"ok": False, "error": "Muse is offline"}
        chat = request.get("session_id")
        if not isinstance(chat, str) or not re.fullmatch(r"[0-9a-f-]{36}", chat):
            return {"ok": False, "error": "Invalid conversation"}
        try:
            audio = voice_wav(request.get("wav"))
        except ValueError as error:
            return {"ok": False, "error": str(error)}

        def send():
            return session.send_voice(audio, chat, output_modality="text", device="mcu-wearable")

        return await self._send_and_wait(session, send, chat, 40)


async def main():
    data = Path(os.environ.get("XDG_DATA_HOME") or Path.home() / ".local" / "share") / "galaxy-os"
    os.environ.setdefault("MUSEGADGET_STATE_DIR", str(data / "muse-device"))
    socket = Path(os.environ.get("MUSEGADGET_SOCKET") or data / "muse.sock")
    if config.pairing_problem(config.load_json(config.PAIRING_FILE)) is not None:
        raise SystemExit(f"Pair the Muse gadget using {config.state_dir()} before starting this service.")
    socket.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    service = WatchMuse(identity.load_or_create(), Executor(Account.current()), config.sdk_token())
    for sig in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(sig, service.stop)
    async with await service.serve_local(socket):
        await service.run()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(main())
