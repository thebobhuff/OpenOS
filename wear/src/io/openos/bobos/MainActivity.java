package io.openos.bobos;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.format.DateFormat;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public final class MainActivity extends Activity {
    private static final int DARK = 0xff081119;
    private static final int CYAN = 0xff6cf5ff;
    private static final int YELLOW = 0xfffaf145;
    private static final int MUTED = 0xffa2b9c4;
    private static final Typeface MONO = Typeface.create("monospace", Typeface.BOLD);

    private enum Screen { CLOCK, LAUNCHER, TIMER, STOPWATCH }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            updateReadings();
            handler.postDelayed(this, screen == Screen.STOPWATCH ? 100 : 500);
        }
    };
    private final BroadcastReceiver batteryReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            int level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
            int scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
            battery = scale > 0 && level >= 0 ? Math.min(100, Math.round(level * 100f / scale)) : -1;
            int status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, BatteryManager.BATTERY_STATUS_UNKNOWN);
            charging = status == BatteryManager.BATTERY_STATUS_CHARGING;
            updateBattery();
        }
    };

    private Screen screen = Screen.CLOCK;
    private TextView primary;
    private TextView secondary;
    private TextView batteryView;
    private Button toggle;
    private int battery = -1;
    private boolean charging;
    private long timerPreset = 60_000;
    private long timerRemaining = timerPreset;
    private long timerEnd;
    private long stopwatchElapsed;
    private long stopwatchStart = -1;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
        }
        if (state != null) {
            timerPreset = state.getLong("timerPreset", timerPreset);
            timerRemaining = state.getLong("timerRemaining", timerRemaining);
            timerEnd = state.getLong("timerEnd");
            stopwatchElapsed = state.getLong("stopwatchElapsed");
            stopwatchStart = state.getLong("stopwatchStart", -1);
            screen = Screen.valueOf(state.getString("screen", Screen.CLOCK.name()));
        }
        show(screen);
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putString("screen", screen.name());
        state.putLong("timerPreset", timerPreset);
        state.putLong("timerRemaining", timerRemaining);
        state.putLong("timerEnd", timerEnd);
        state.putLong("stopwatchElapsed", stopwatchElapsed);
        state.putLong("stopwatchStart", stopwatchStart);
        super.onSaveInstanceState(state);
    }

    @Override protected void onStart() {
        super.onStart();
        IntentFilter filter = new IntentFilter(Intent.ACTION_BATTERY_CHANGED);
        Intent initial = Build.VERSION.SDK_INT >= 33
                ? registerReceiver(batteryReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
                : registerReceiver(batteryReceiver, filter);
        if (initial != null) batteryReceiver.onReceive(this, initial);
        handler.post(tick);
    }

    @Override protected void onStop() {
        handler.removeCallbacks(tick);
        unregisterReceiver(batteryReceiver);
        super.onStop();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            if (Build.VERSION.SDK_INT >= 30) {
                WindowInsetsController controller = getWindow().getInsetsController();
                if (controller != null) controller.hide(WindowInsets.Type.systemBars());
            } else {
                getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
            }
        }
    }

    @Override public void onBackPressed() {
        back();
    }

    private void back() {
        switch (screen) {
            case CLOCK: finish(); break;
            case LAUNCHER: show(Screen.CLOCK); break;
            default: show(Screen.LAUNCHER); break;
        }
    }

    private void show(Screen next) {
        screen = next;
        primary = null;
        secondary = null;
        batteryView = null;
        toggle = null;
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(DARK);
        if (next == Screen.CLOCK) {
            drawClock(root);
        } else {
            ScrollView scroll = new ScrollView(this);
            scroll.setVerticalScrollBarEnabled(false);
            scroll.setFillViewport(true);
            LinearLayout rows = new LinearLayout(this);
            rows.setOrientation(LinearLayout.VERTICAL);
            rows.setGravity(Gravity.CENTER);
            int width = getResources().getConfiguration().screenWidthDp;
            rows.setPadding(dp(width * .17f), dp(width * .23f), dp(width * .17f), dp(width * .23f));
            scroll.addView(rows);
            root.addView(scroll);
            if (next == Screen.LAUNCHER) drawLauncher(rows);
            else drawTiming(rows, next);
        }
        setContentView(root);
        updateReadings();
        updateBattery();
    }

    private void drawClock(FrameLayout root) {
        DialView dial = new DialView(this);
        dial.setContentDescription("Open BobOS apps");
        dial.setOnClickListener(view -> show(Screen.LAUNCHER));
        root.addView(dial, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout readings = new LinearLayout(this);
        readings.setOrientation(LinearLayout.VERTICAL);
        readings.setGravity(Gravity.CENTER);
        batteryView = label(11, CYAN);
        readings.addView(batteryView);
        primary = label(getResources().getConfiguration().screenWidthDp * .235f, YELLOW);
        primary.setMaxLines(1);
        readings.addView(primary);
        secondary = label(12, MUTED);
        readings.addView(secondary);
        root.addView(readings, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
    }

    private void drawLauncher(LinearLayout rows) {
        heading(rows, "BobOS");
        action(rows, "Clock", () -> show(Screen.CLOCK));
        action(rows, "Timer", () -> show(Screen.TIMER));
        action(rows, "Stopwatch", () -> show(Screen.STOPWATCH));
    }

    private void drawTiming(LinearLayout rows, Screen mode) {
        heading(rows, mode == Screen.TIMER ? "Timer" : "Stopwatch");
        primary = label(30, YELLOW);
        rows.addView(primary);
        secondary = label(11, CYAN);
        rows.addView(secondary);
        toggle = action(rows, "Start", () -> {
            long now = SystemClock.elapsedRealtime();
            if (mode == Screen.TIMER) {
                if (timerEnd != 0) {
                    timerRemaining = Math.max(0, timerEnd - now);
                    timerEnd = 0;
                } else {
                    timerEnd = now + (timerRemaining > 0 ? timerRemaining : timerPreset);
                }
            } else if (stopwatchStart >= 0) {
                stopwatchElapsed += now - stopwatchStart;
                stopwatchStart = -1;
            } else {
                stopwatchStart = now;
            }
            updateReadings();
        });
        action(rows, "Reset", () -> {
            if (mode == Screen.TIMER) {
                timerEnd = 0;
                timerRemaining = timerPreset;
            } else {
                stopwatchStart = -1;
                stopwatchElapsed = 0;
            }
            updateReadings();
        });
        if (mode == Screen.TIMER) {
            action(rows, "Change preset", () -> {
                timerPreset = timerPreset == 60_000 ? 300_000 : timerPreset == 300_000 ? 600_000 : 60_000;
                timerRemaining = timerPreset;
                timerEnd = 0;
                updateReadings();
            });
        }
        action(rows, "Back", this::back);
    }

    private void updateReadings() {
        long now = SystemClock.elapsedRealtime();
        if (timerEnd != 0 && timerEnd <= now) {
            timerEnd = 0;
            timerRemaining = 0;
        }
        switch (screen) {
            case CLOCK:
                Date date = new Date();
                String time = DateFormat.getTimeFormat(this).format(date);
                String period = new SimpleDateFormat("a", Locale.getDefault()).format(date);
                if (!DateFormat.is24HourFormat(this)) time = time.replace(period, "").trim();
                setText(primary, time);
                String day = new SimpleDateFormat("EEE · MMM d", Locale.getDefault()).format(date);
                setText(secondary, DateFormat.is24HourFormat(this) ? day : period + " · " + day);
                break;
            case TIMER:
                long seconds = ((timerEnd == 0 ? timerRemaining : timerEnd - now) + 999) / 1000;
                setText(primary, duration(seconds));
                setText(secondary, seconds == 0 ? "Done" : (timerPreset / 60_000) + " min preset");
                setText(toggle, timerEnd != 0 ? "Pause" :
                        timerRemaining > 0 && timerRemaining < timerPreset ? "Resume" : "Start");
                break;
            case STOPWATCH:
                long elapsed = stopwatchElapsed + (stopwatchStart >= 0 ? now - stopwatchStart : 0);
                setText(primary, duration(elapsed / 1000) + "." + (elapsed / 100 % 10));
                setText(secondary, stopwatchStart >= 0 ? "Running" : elapsed > 0 ? "Paused" : "Ready");
                setText(toggle, stopwatchStart >= 0 ? "Pause" : elapsed > 0 ? "Resume" : "Start");
                break;
            default:
                break;
        }
    }

    private void updateBattery() {
        if (batteryView == null) return;
        batteryView.setVisibility(battery < 0 ? View.INVISIBLE : View.VISIBLE);
        if (battery >= 0) {
            batteryView.setTextColor(charging ? YELLOW : CYAN);
            setText(batteryView, (charging ? "ϟ " : "") + battery + "%");
            batteryView.setContentDescription("Battery " + battery + " percent" + (charging ? ", charging" : ""));
        }
    }

    private void heading(LinearLayout rows, String text) {
        TextView heading = label(21, YELLOW);
        heading.setText(text);
        heading.setAccessibilityHeading(true);
        rows.addView(heading);
    }

    private Button action(LinearLayout rows, String text, Runnable callback) {
        Button button = new Button(this);
        button.setText(text);
        button.setAllCaps(false);
        button.setTextSize(14);
        button.setTextColor(CYAN);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(0xff13242c);
        shape.setStroke(dp(1), 0xff355760);
        shape.setCornerRadius(dp(18));
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x406cf5ff), shape, null));
        LinearLayout.LayoutParams slot = new LinearLayout.LayoutParams(-1, -2);
        slot.topMargin = dp(5);
        button.setMinimumHeight(dp(44));
        rows.addView(button, slot);
        button.setOnClickListener(view -> callback.run());
        return button;
    }

    private TextView label(float size, int color) {
        TextView view = new TextView(this);
        view.setGravity(Gravity.CENTER);
        view.setTextColor(color);
        view.setTextSize(size);
        view.setTypeface(MONO);
        return view;
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private static String duration(long seconds) {
        return String.format(Locale.ROOT, "%02d:%02d", seconds / 60, seconds % 60);
    }

    private static void setText(TextView view, String text) {
        if (!text.contentEquals(view.getText())) view.setText(text);
    }

    private static final class DialView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

        DialView(Context context) {
            super(context);
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float x = getWidth() / 2f;
            float y = getHeight() / 2f;
            float radius = Math.min(x, y) * .94f;
            paint.setStrokeWidth(radius / 85);
            for (int tick = 0; tick < 60; tick++) {
                double angle = tick * Math.PI / 30;
                float cos = (float) Math.cos(angle);
                float sin = (float) Math.sin(angle);
                float start = radius * (tick % 5 == 0 ? .91f : .97f);
                paint.setColor(tick % 5 == 0 ? CYAN : 0xff405e66);
                canvas.drawLine(x + start * cos, y + start * sin,
                        x + radius * cos, y + radius * sin, paint);
            }
        }
    }
}
