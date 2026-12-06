package io.openos.bobos;

import android.app.Activity;
import android.app.AlertDialog;
import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.nfc.NfcAdapter;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.tech.Ndef;
import android.provider.Settings;
import android.text.format.DateFormat;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Calendar;
import java.util.Locale;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

public final class MainActivity extends Activity {
    private static final int DARK = 0xff081119;
    private static final int CYAN = 0xff6cf5ff;
    private static final int YELLOW = 0xfffaf145;
    private static final int MUTED = 0xffa2b9c4;
    private static final Typeface MONO = Typeface.create("monospace", Typeface.BOLD);

    private enum Screen { CLOCK, LAUNCHER, TIMER, STOPWATCH, FACES, WEATHER, MUSE,
        CONNECTIVITY, DIAGNOSTICS, DISPLAY, SYSTEM, UPDATES }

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
    private TextView weatherOnFace;
    private WatchFace faceView;
    private int face;
    private SharedPreferences preferences;
    private Typeface clockTypeface;
    private TextView nfcResult;
    private NfcAdapter tagReader;
    private boolean fontPending;
    private boolean settingsOpened;
    private final ExecutorService worker = Executors.newFixedThreadPool(3);
    private JSONObject weather;
    private long lastWeather;
    private boolean weatherPending;
    private TextView weatherResult;
    private TextView museResult;
    private Button museTalk;
    private MuseAvatar museAvatar;
    private String museToken;
    private boolean musePending;
    private boolean museVoice;
    private VoiceNote recording;
    private TextView sensorReading;
    private SensorManager sensors;
    private final float[][] samples = new float[4][];
    private final int[] sampleTypes = {Sensor.TYPE_ACCELEROMETER, Sensor.TYPE_GYROSCOPE,
            Sensor.TYPE_LIGHT, Sensor.TYPE_PRESSURE};
    private final SensorEventListener sensorListener = new SensorEventListener() {
        @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
        @Override public void onSensorChanged(SensorEvent event) {
            for (int i = 0; i < sampleTypes.length; i++) {
                if (event.sensor.getType() == sampleTypes[i]) samples[i] = event.values.clone();
            }
        }
    };
    private int battery = -1;
    private boolean charging;
    private long timerPreset = 60_000;
    private long timerRemaining = timerPreset;
    private long timerEnd;
    private long stopwatchElapsed;
    private long stopwatchStart = -1;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        preferences = getSharedPreferences("bobos", MODE_PRIVATE);
        sensors = getSystemService(SensorManager.class);
        face = Math.max(0, Math.min(WatchFace.NAMES.length - 1, preferences.getInt("face", 0)));
        if (preferences.contains("clock-font")) {
            try {
                clockTypeface = Typeface.createFromFile(new File(getFilesDir(), "clock-font.ttf"));
            } catch (RuntimeException missing) {
                preferences.edit().remove("clock-font").apply();
            }
        }
        try (InputStream asset = getAssets().open("muse-token")) {
            museToken = new String(WatchNetwork.read(asset, 128), StandardCharsets.US_ASCII).trim();
        } catch (Exception ignored) {
            museToken = null;
        }
        brightness(preferences.getFloat("brightness", -1));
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
        if (screen == Screen.DIAGNOSTICS) startSensors();
        if (screen == Screen.WEATHER || preferences.getBoolean("weather-face", false)) refreshWeather(false);
        handler.post(tick);
    }

    @Override protected void onStop() {
        handler.removeCallbacks(tick);
        sensors.unregisterListener(sensorListener);
        if (recording != null) recording.stop(true);
        unregisterReceiver(batteryReceiver);
        super.onStop();
    }

    @Override protected void onPause() {
        stopTagReader();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (settingsOpened && screen == Screen.CONNECTIVITY) show(Screen.CONNECTIVITY);
        settingsOpened = false;
    }

    @Override protected void onDestroy() {
        worker.shutdownNow();
        super.onDestroy();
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
        sensors.unregisterListener(sensorListener);
        stopTagReader();
        if (recording != null) recording.stop(true);
        screen = next;
        primary = null;
        secondary = null;
        batteryView = null;
        toggle = null;
        faceView = null;
        weatherOnFace = null;
        weatherResult = null;
        museResult = null;
        museTalk = null;
        museAvatar = null;
        sensorReading = null;
        nfcResult = null;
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
            switch (next) {
                case LAUNCHER: drawLauncher(rows); break;
                case TIMER: case STOPWATCH: drawTiming(rows, next); break;
                case FACES: drawFaces(rows); break;
                case WEATHER: drawWeather(rows); break;
                case MUSE: drawMuse(rows); break;
                case CONNECTIVITY: drawConnectivity(rows); break;
                case DIAGNOSTICS: drawDiagnostics(rows); break;
                case DISPLAY: drawDisplay(rows); break;
                case SYSTEM: drawSystem(rows); break;
                case UPDATES: drawUpdates(rows); break;
                default: break;
            }
        }
        setContentView(root);
        updateReadings();
        updateBattery();
    }

    private void drawClock(FrameLayout root) {
        root.setBackgroundColor(WatchFace.background(face));
        faceView = new WatchFace(this, face);
        faceView.setContentDescription("Open BobOS apps");
        faceView.setOnClickListener(view -> show(Screen.LAUNCHER));
        root.addView(faceView, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout readings = new LinearLayout(this);
        readings.setOrientation(LinearLayout.VERTICAL);
        readings.setGravity(Gravity.CENTER);
        batteryView = label(11, WatchFace.ink(face));
        readings.addView(batteryView);
        if (WatchFace.analog(face)) batteryView.setTranslationY(-dp(60));
        float size = getResources().getConfiguration().screenWidthDp * .235f;
        primary = label(WatchFace.analog(face) ? 11 : size, face == 0 || face == 1 ? YELLOW : WatchFace.ink(face));
        if (clockTypeface != null) primary.setTypeface(clockTypeface);
        primary.setMaxLines(1);
        if (WatchFace.analog(face)) primary.setVisibility(View.INVISIBLE);
        readings.addView(primary);
        secondary = label(12, face == 0 ? MUTED : WatchFace.ink(face));
        if (WatchFace.analog(face)) secondary.setVisibility(View.GONE);
        readings.addView(secondary);
        weatherOnFace = label(11, WatchFace.ink(face));
        if (WatchFace.analog(face)) weatherOnFace.setTranslationY(dp(37));
        readings.addView(weatherOnFace);
        root.addView(readings, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
    }

    private void drawLauncher(LinearLayout rows) {
        heading(rows, "BobOS");
        action(rows, "Clock", () -> show(Screen.CLOCK));
        action(rows, "Faces", () -> show(Screen.FACES));
        action(rows, "Timer", () -> show(Screen.TIMER));
        action(rows, "Stopwatch", () -> show(Screen.STOPWATCH));
        action(rows, "Weather", () -> show(Screen.WEATHER));
        action(rows, "Muse", () -> show(Screen.MUSE));
        action(rows, "Connectivity", () -> show(Screen.CONNECTIVITY));
        action(rows, "Diagnostics", () -> show(Screen.DIAGNOSTICS));
        action(rows, "Display", () -> show(Screen.DISPLAY));
        action(rows, "System", () -> show(Screen.SYSTEM));
        action(rows, "Updates", () -> show(Screen.UPDATES));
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
                faceView.update(Calendar.getInstance());
                Date date = new Date();
                String time = DateFormat.getTimeFormat(this).format(date);
                String period = new SimpleDateFormat("a", Locale.getDefault()).format(date);
                if (!DateFormat.is24HourFormat(this)) time = time.replace(period, "").trim();
                setText(primary, time);
                String day = new SimpleDateFormat("EEE · MMM d", Locale.getDefault()).format(date);
                setText(secondary, DateFormat.is24HourFormat(this) ? day : period + " · " + day);
                if (WatchFace.analog(face)) faceView.setContentDescription(time + ". Open BobOS apps");
                if (preferences.getBoolean("weather-face", false)) refreshWeather(false);
                updateWeatherFace();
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
            case DIAGNOSTICS:
                updateSensors();
                break;
            case MUSE:
                float lift = (float) Math.sin(now / 450.0) * dp(musePending ? 4 : 2);
                museAvatar.animate().translationY(lift).setDuration(500).start();
                break;
            default:
                break;
        }
    }

    private void updateBattery() {
        if (batteryView == null) return;
        batteryView.setVisibility(battery < 0 ? View.INVISIBLE : View.VISIBLE);
        if (battery >= 0) {
            batteryView.setTextColor(charging && face != 4 && face != 6 ? YELLOW : WatchFace.ink(face));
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

    private void drawFaces(LinearLayout rows) {
        for (int i = 0; i < WatchFace.NAMES.length; i++) {
            final int selected = i;
            Button item = action(rows, WatchFace.NAMES[i] + (face == i ? " ✓" : ""), () -> {
                face = selected;
                preferences.edit().putInt("face", face).apply();
                show(Screen.CLOCK);
            });
            item.setTextColor(WatchFace.ink(i));
            if (i == 4 || i == 6) item.setTextColor(CYAN);
        }
        action(rows, "Back", this::back);
    }

    private TextView details(LinearLayout rows, String text) {
        TextView view = label(13, MUTED);
        view.setTypeface(Typeface.DEFAULT);
        view.setPadding(0, dp(5), 0, dp(5));
        view.setText(text);
        rows.addView(view, new LinearLayout.LayoutParams(-1, -2));
        return view;
    }

    private EditText entry(String hint, int maximum) {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setHint(hint);
        input.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(maximum)});
        return input;
    }

    private void drawWeather(LinearLayout rows) {
        heading(rows, "Weather");
        weatherResult = details(rows, "");
        weatherSummary();
        action(rows, "Refresh", () -> refreshWeather(true));
        action(rows, "Choose city", this::searchCity);
        action(rows, preferences.getBoolean("celsius", false) ? "Switch to °F" : "Switch to °C", () -> {
            preferences.edit().putBoolean("celsius", !preferences.getBoolean("celsius", false)).apply();
            show(Screen.WEATHER);
        });
        action(rows, preferences.getBoolean("weather-face", false) ? "Hide on face" : "Show on face", () -> {
            preferences.edit().putBoolean("weather-face", !preferences.getBoolean("weather-face", false)).apply();
            show(Screen.WEATHER);
        });
        details(rows, "Weather by Open-Meteo");
        action(rows, "Back", this::back);
        refreshWeather(false);
    }

    private void searchCity() {
        EditText input = entry("City name", 80);
        new AlertDialog.Builder(this).setTitle("Choose city").setView(input)
                .setNegativeButton("Cancel", null).setPositiveButton("Search", (dialog, which) -> {
                    String query = input.getText().toString().trim();
                    if (query.isEmpty()) return;
                    submit(() -> WatchNetwork.search(query), results -> {
                        if (screen != Screen.WEATHER) return;
                        if (results == null || results.length() == 0) {
                            setText(weatherResult, results == null ? "City search unavailable" : "No matching cities");
                            return;
                        }
                        String[] names = new String[results.length()];
                        for (int i = 0; i < names.length; i++) {
                            JSONObject place = results.optJSONObject(i);
                            names[i] = place.optString("name") + ", " + place.optString("admin1", place.optString("country"));
                        }
                        new AlertDialog.Builder(this).setItems(names, (select, index) -> {
                            JSONObject place = results.optJSONObject(index);
                            preferences.edit().putString("city", names[index])
                                    .putFloat("lat", (float) place.optDouble("latitude"))
                                    .putFloat("lon", (float) place.optDouble("longitude")).apply();
                            weather = null;
                            refreshWeather(true);
                        }).show();
                    });
                }).show();
    }

    private void refreshWeather(boolean force) {
        if (weatherPending || (!force && SystemClock.elapsedRealtime() - lastWeather < 600000 && lastWeather != 0)) return;
        weatherPending = true;
        float lat = preferences.getFloat("lat", 29.76f);
        float lon = preferences.getFloat("lon", -95.37f);
        if (weatherResult != null) setText(weatherResult, "Loading weather…");
        submit(() -> WatchNetwork.forecast(lat, lon), data -> {
            weatherPending = false;
            if (lat != preferences.getFloat("lat", 29.76f) || lon != preferences.getFloat("lon", -95.37f)) {
                refreshWeather(true);
                return;
            }
            lastWeather = SystemClock.elapsedRealtime();
            if (data != null && data.optJSONObject("current") != null) weather = data;
            weatherSummary();
            if (data == null && weatherResult != null && weather != null) {
                weatherResult.append("\nShowing the last reading");
            }
            updateWeatherFace();
        });
    }

    private String temperature(double value) {
        if (!Double.isFinite(value)) return "—";
        boolean celsius = preferences.getBoolean("celsius", false);
        return Math.round(celsius ? value : value * 1.8 + 32) + (celsius ? "°C" : "°F");
    }

    private void weatherSummary() {
        if (weatherResult == null) return;
        String city = preferences.getString("city", "Houston");
        if (weather == null) {
            setText(weatherResult, city + (lastWeather == 0 ? "\nLoading weather…" : "\nWeather unavailable"));
            return;
        }
        JSONObject current = weather.optJSONObject("current");
        StringBuilder lines = new StringBuilder(city).append("\n")
                .append(temperature(current.optDouble("temperature_2m"))).append(" · ")
                .append(WatchNetwork.conditions(current.optInt("weather_code")));
        JSONObject daily = weather.optJSONObject("daily");
        if (daily != null) {
            JSONArray dates = daily.optJSONArray("time");
            JSONArray low = daily.optJSONArray("temperature_2m_min");
            JSONArray high = daily.optJSONArray("temperature_2m_max");
            if (dates != null && low != null && high != null) for (int i = 0; i < dates.length(); i++) {
                lines.append("\n").append(dates.optString(i)).append("  ")
                        .append(temperature(low.optDouble(i))).append(" / ").append(temperature(high.optDouble(i)));
            }
        }
        setText(weatherResult, lines.toString());
    }

    private void updateWeatherFace() {
        if (weatherOnFace == null) return;
        boolean enabled = preferences.getBoolean("weather-face", false) && weather != null;
        weatherOnFace.setVisibility(enabled ? View.VISIBLE : View.GONE);
        if (enabled) setText(weatherOnFace, temperature(weather.optJSONObject("current").optDouble("temperature_2m")));
    }

    private <T> void submit(Callable<T> work, Consumer<T> result) {
        worker.execute(() -> {
            T value = null;
            try {
                value = work.call();
            } catch (Exception ignored) {
                // Each screen reports its own unavailable state.
            }
            T finished = value;
            runOnUiThread(() -> {
                if (!isDestroyed()) result.accept(finished);
            });
        });
    }

    private void drawConnectivity(LinearLayout rows) {
        heading(rows, "Connectivity");
        ConnectivityManager network = getSystemService(ConnectivityManager.class);
        NetworkCapabilities active = network.getNetworkCapabilities(network.getActiveNetwork());
        if (active != null && active.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) details(rows, "Internet via Wi-Fi");
        else if (active != null && active.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) details(rows, "Internet via LTE");
        else details(rows, "No reported Wi-Fi or LTE connection");
        action(rows, "Wi-Fi settings", () -> settings(Settings.ACTION_WIFI_SETTINGS));
        action(rows, "Bluetooth settings", () -> settings(Settings.ACTION_BLUETOOTH_SETTINGS));
        NfcAdapter nfc = NfcAdapter.getDefaultAdapter(this);
        details(rows, nfc == null ? "NFC unavailable" : nfc.isEnabled() ? "NFC on" : "NFC off");
        if (nfc != null) {
            action(rows, "NFC settings", () -> settings(Settings.ACTION_NFC_SETTINGS));
            if (nfc.isEnabled()) action(rows, "Read NFC tag", () -> readTag(nfc));
            nfcResult = details(rows, "");
        }
        action(rows, "Mobile network", () -> settings(Settings.ACTION_WIRELESS_SETTINGS));
        action(rows, "Back", this::back);
    }

    private void settings(String action) {
        settingsOpened = true;
        try {
            startActivity(new Intent(action));
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            startActivity(new Intent(Settings.ACTION_SETTINGS));
        }
    }

    private void brightness(float level) {
        WindowManager.LayoutParams params = getWindow().getAttributes();
        params.screenBrightness = level;
        getWindow().setAttributes(params);
        preferences.edit().putFloat("brightness", level).apply();
    }

    private void drawDisplay(LinearLayout rows) {
        heading(rows, "Display");
        details(rows, "Wear OS manages wrist wake and screen timeout.");
        action(rows, "Dim BobOS", () -> brightness(.25f));
        action(rows, "Bright BobOS", () -> brightness(.9f));
        action(rows, "System brightness", () -> brightness(-1));
        action(rows, "Google Fonts", this::chooseFont);
        if (preferences.contains("clock-font")) {
            details(rows, "Clock font · " + preferences.getString("clock-font", ""));
            action(rows, "Reset clock font", () -> {
                clockTypeface = null;
                preferences.edit().remove("clock-font").apply();
                show(Screen.DISPLAY);
            });
        }
        action(rows, "Watch display settings", () -> settings(Settings.ACTION_DISPLAY_SETTINGS));
        action(rows, "Back", this::back);
    }

    private void chooseFont() {
        if (fontPending) {
            toast("A font is downloading");
            return;
        }
        EditText input = entry("e.g. Space Grotesk", 64);
        new AlertDialog.Builder(this).setTitle("Google Fonts").setView(input)
                .setNegativeButton("Cancel", null).setPositiveButton("Apply", (dialog, which) -> {
                    String family = input.getText().toString().trim();
                    if (family.isEmpty()) return;
                    fontPending = true;
                    submit(() -> {
                        byte[] font = WatchNetwork.font(family);
                        File temporary = new File(getFilesDir(), "clock-font.tmp");
                        Files.write(temporary.toPath(), font);
                        try {
                            Typeface type = Typeface.createFromFile(temporary);
                            Files.move(temporary.toPath(), new File(getFilesDir(), "clock-font.ttf").toPath(),
                                    StandardCopyOption.REPLACE_EXISTING);
                            return type;
                        } finally {
                            Files.deleteIfExists(temporary.toPath());
                        }
                    }, type -> {
                        fontPending = false;
                        if (type == null) {
                            toast("This font could not be loaded");
                            return;
                        }
                        clockTypeface = type;
                        preferences.edit().putString("clock-font", family).apply();
                        if (screen == Screen.DISPLAY) show(Screen.DISPLAY);
                        if (screen == Screen.CLOCK) primary.setTypeface(clockTypeface);
                    });
                }).show();
    }

    private void readTag(NfcAdapter nfc) {
        try {
            nfc.enableReaderMode(this, tag -> {
                Ndef ndef = Ndef.get(tag);
                NdefMessage message = ndef == null ? null : ndef.getCachedNdefMessage();
                String reading = "No supported NDEF record";
                if (message != null) for (NdefRecord record : message.getRecords()) {
                    android.net.Uri uri = record.toUri();
                    String scheme = uri == null ? "" : uri.getScheme();
                    if ("https".equals(scheme) || "http".equals(scheme) || "tel".equals(scheme) || "mailto".equals(scheme)) {
                        reading = uri.toString();
                        break;
                    }
                    byte[] payload = record.getPayload();
                    if (record.getTnf() == NdefRecord.TNF_WELL_KNOWN
                            && java.util.Arrays.equals(record.getType(), NdefRecord.RTD_TEXT) && payload.length > 1) {
                        int start = 1 + (payload[0] & 0x3f);
                        if (start <= payload.length) {
                            reading = new String(payload, start, payload.length - start,
                                    (payload[0] & 0x80) == 0 ? StandardCharsets.UTF_8 : StandardCharsets.UTF_16);
                            break;
                        }
                    }
                }
                String result = reading.length() <= 180 ? reading : reading.substring(0, 180);
                runOnUiThread(() -> {
                    if (nfcResult != null && tagReader == nfc) {
                        setText(nfcResult, result);
                        stopTagReader();
                    }
                });
            }, NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_NFC_B | NfcAdapter.FLAG_READER_NFC_F
                    | NfcAdapter.FLAG_READER_NFC_V, null);
            tagReader = nfc;
            setText(nfcResult, "Hold a tag next to the watch");
        } catch (UnsupportedOperationException | SecurityException unavailable) {
            setText(nfcResult, "NFC tag reader unavailable");
        }
    }

    private void stopTagReader() {
        if (tagReader != null) {
            try {
                tagReader.disableReaderMode(this);
            } catch (UnsupportedOperationException | IllegalStateException ignored) {
                // Wear OS may already have ended the reader session.
            }
            tagReader = null;
        }
    }

    private void drawDiagnostics(LinearLayout rows) {
        heading(rows, "Diagnostics");
        sensorReading = details(rows, "Reading sensors…");
        details(rows, "Health sensor: " + (sensors.getDefaultSensor(Sensor.TYPE_HEART_RATE) != null ? "present" : "unavailable"));
        action(rows, "Check GPS fix", () -> locate(rows));
        action(rows, "Back", this::back);
        startSensors();
    }

    private void startSensors() {
        for (int type : sampleTypes) {
            Sensor sensor = sensors.getDefaultSensor(type);
            if (sensor != null) sensors.registerListener(sensorListener, sensor, SensorManager.SENSOR_DELAY_UI);
        }
    }

    private void updateSensors() {
        if (sensorReading == null) return;
        String[] labels = {"Acceleration (m/s²)", "Rotation (rad/s)", "Light (lx)", "Pressure (hPa)"};
        StringBuilder readings = new StringBuilder("Battery ").append(battery < 0 ? "—" : battery + "%");
        for (int i = 0; i < labels.length; i++) {
            readings.append("\n").append(labels[i]).append("\n");
            float[] sample = samples[i];
            if (sample == null) readings.append(sensors.getDefaultSensor(sampleTypes[i]) == null ? "Not exposed" : "Waiting");
            else if (sample.length >= 3 && i < 2) readings.append(String.format(Locale.ROOT,
                    "%.1f / %.1f / %.1f", sample[0], sample[1], sample[2]));
            else readings.append(String.format(Locale.ROOT, "%.1f", sample[0]));
        }
        setText(sensorReading, readings.toString());
    }

    private void locate(LinearLayout rows) {
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION}, 2);
            return;
        }
        LocationManager manager = getSystemService(LocationManager.class);
        if (Build.VERSION.SDK_INT < 30 || !manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            toast("GPS is unavailable or disabled");
            return;
        }
        TextView reading = details(rows, "Waiting for a GPS fix…");
        android.os.CancellationSignal cancel = new android.os.CancellationSignal();
        handler.postDelayed(() -> {
            if ("Waiting for a GPS fix…".contentEquals(reading.getText())) {
                cancel.cancel();
                setText(reading, "No GPS fix yet");
            }
        }, 20000);
        try {
            manager.getCurrentLocation(LocationManager.GPS_PROVIDER, cancel, getMainExecutor(), location ->
                    setText(reading, location == null ? "No GPS fix yet" :
                            String.format(Locale.ROOT, "%.4f°, %.4f° · ±%.0f m",
                                    location.getLatitude(), location.getLongitude(), location.getAccuracy())));
        } catch (SecurityException | IllegalArgumentException unavailable) {
            setText(reading, "GPS is unavailable");
        }
    }

    private void drawSystem(LinearLayout rows) {
        heading(rows, "System");
        details(rows, Build.MODEL + "\nAndroid " + Build.VERSION.RELEASE + " · API " + Build.VERSION.SDK_INT
                + "\n" + Build.DISPLAY + "\n" + String.join(", ", Build.SUPPORTED_ABIS));
        action(rows, "About watch", () -> settings(Settings.ACTION_DEVICE_INFO_SETTINGS));
        action(rows, "Back", this::back);
    }

    private void drawUpdates(LinearLayout rows) {
        heading(rows, "Updates");
        String version;
        try {
            version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException impossible) {
            version = "unknown";
        }
        details(rows, "BobOS " + version + "\nInstall BobOS APK updates from the paired PC.");
        action(rows, "Watch software settings", () -> settings(Settings.ACTION_DEVICE_INFO_SETTINGS));
        action(rows, "Back", this::back);
    }

    private void drawMuse(LinearLayout rows) {
        heading(rows, "Muse");
        museAvatar = new MuseAvatar(this);
        rows.addView(museAvatar, new LinearLayout.LayoutParams(dp(58), dp(58)));
        museResult = details(rows, museToken == null ? "Connect the Muse relay from the PC." : "Checking Muse…");
        museTalk = action(rows, "Hold to talk", () -> toast("Press and hold to record"));
        museTalk.setEnabled(false);
        museTalk.setOnTouchListener((view, event) -> {
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                startRecording();
                return true;
            }
            if (event.getActionMasked() == MotionEvent.ACTION_UP
                    || event.getActionMasked() == MotionEvent.ACTION_CANCEL) {
                if (recording != null) recording.stop(event.getActionMasked() == MotionEvent.ACTION_CANCEL);
                return true;
            }
            return true;
        });
        action(rows, "Type a message", this::typeMuse);
        action(rows, "Check connection", this::checkMuse);
        action(rows, "Back", this::back);
        checkMuse();
    }

    private void checkMuse() {
        if (museToken == null || musePending) return;
        setText(museResult, "Checking Muse…");
        submit(() -> WatchNetwork.request(WatchNetwork.MUSE_URL + "/status", museToken, null, null), result -> {
            museVoice = result != null && result.optBoolean("voice");
            if (museResult != null && !musePending) {
                setText(museResult, result == null ? "PC relay unavailable" : museMessage(result));
                museTalk.setEnabled(museVoice);
            }
        });
    }

    private String museMessage(JSONObject response) {
        String reply = response.optString("reply");
        if (!reply.isEmpty()) return reply;
        switch (response.optString("status")) {
            case "ready": return museVoice ? "Ready" : "Text ready · voice service offline";
            case "sdk-missing": return "Muse SDK is missing on the PC";
            case "service-offline": case "voice-offline": return "Muse service is offline on the PC";
            case "busy": return "Muse is finishing another request";
            case "timeout": return "Muse reply timed out";
            default: return "Muse response unavailable";
        }
    }

    private void startRecording() {
        if (musePending || !museVoice || museToken == null) return;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 1);
            return;
        }
        VoiceNote note = new VoiceNote();
        recording = note;
        musePending = true;
        setText(museResult, "Listening…");
        submit(note::record, wave -> {
            recording = null;
            if (wave == null) {
                musePending = false;
                if (museResult != null) setText(museResult, "No voice note sent");
                return;
            }
            sendMuse("/voice", "audio/wav", wave);
        });
    }

    private void typeMuse() {
        if (museToken == null || musePending) {
            toast(musePending ? "Muse is busy" : "Connect the PC relay first");
            return;
        }
        EditText input = entry("Message to Muse", 280);
        new AlertDialog.Builder(this).setTitle("Muse").setView(input).setNegativeButton("Cancel", null)
                .setPositiveButton("Send", (dialog, which) -> {
                    String text = input.getText().toString().trim();
                    if (!text.isEmpty()) sendMuse("/text", "text/plain; charset=utf-8", text.getBytes(StandardCharsets.UTF_8));
                }).show();
    }

    private void sendMuse(String path, String type, byte[] body) {
        musePending = true;
        if (museResult != null) {
            setText(museResult, "Waiting for Muse…");
            museTalk.setEnabled(false);
        }
        submit(() -> WatchNetwork.request(WatchNetwork.MUSE_URL + path, museToken, type, body), result -> {
            musePending = false;
            if (museResult != null) {
                setText(museResult, result == null ? "PC relay unavailable" : museMessage(result));
                museTalk.setEnabled(museVoice);
            }
        });
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }
}
