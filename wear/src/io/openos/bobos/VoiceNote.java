package io.openos.bobos;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

final class VoiceNote {
    private static final int RATE = 24000;
    private static final int CHANNEL = AudioFormat.CHANNEL_IN_MONO;
    private static final int FORMAT = AudioFormat.ENCODING_PCM_16BIT;
    private volatile boolean released;
    private volatile boolean cancelled;

    void stop(boolean discard) {
        if (discard) cancelled = true;
        released = true;
    }

    @SuppressLint("MissingPermission")
    byte[] record() {
        int minimum = AudioRecord.getMinBufferSize(RATE, CHANNEL, FORMAT);
        if (released) return null;
        if (minimum <= 0) throw new IllegalStateException("Microphone unavailable");
        AudioRecord recorder = new AudioRecord(MediaRecorder.AudioSource.MIC, RATE, CHANNEL, FORMAT,
                Math.max(minimum, 4096));
        ByteArrayOutputStream pcm = new ByteArrayOutputStream();
        try {
            if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                throw new IllegalStateException("Microphone unavailable");
            }
            recorder.startRecording();
            byte[] buffer = new byte[1024];
            while (!released && pcm.size() < RATE * 2 * 20) {
                int count = recorder.read(buffer, 0, Math.min(buffer.length, RATE * 2 * 20 - pcm.size()));
                if (count <= 0) break;
                pcm.write(buffer, 0, count);
            }
        } finally {
            recorder.release();
        }
        if (cancelled || pcm.size() < RATE / 5) return null;
        byte[] samples = pcm.toByteArray();
        ByteBuffer wave = ByteBuffer.allocate(44 + samples.length).order(ByteOrder.LITTLE_ENDIAN);
        wave.putInt(0x46464952).putInt(36 + samples.length).putInt(0x45564157);
        wave.putInt(0x20746d66).putInt(16).putShort((short) 1).putShort((short) 1);
        wave.putInt(RATE).putInt(RATE * 2).putShort((short) 2).putShort((short) 16);
        wave.putInt(0x61746164).putInt(samples.length).put(samples);
        return wave.array();
    }
}
