package io.openos.bobos;

import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class WatchNetwork {
    static final String MUSE_URL = "http://127.0.0.1:4187";

    static JSONArray search(String name) throws Exception {
        JSONObject data = request("https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&name="
                + Uri.encode(name), null, null, null);
        JSONArray results = data.optJSONArray("results");
        return results == null ? new JSONArray() : results;
    }

    static JSONObject forecast(double latitude, double longitude) throws Exception {
        return request("https://api.open-meteo.com/v1/forecast?latitude=" + latitude
                + "&longitude=" + longitude + "&timezone=auto&forecast_days=3"
                + "&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min",
                null, null, null);
    }

    static String conditions(int code) {
        if (code == 0) return "Clear";
        if (code <= 3) return "Cloudy";
        if (code <= 48) return "Fog";
        if (code >= 95) return "Thunderstorms";
        if ((code >= 71 && code <= 77) || code >= 85) return "Snow";
        return "Rain";
    }

    static byte[] font(String family) throws Exception {
        String address = "https://fonts.googleapis.com/css2?family=" + Uri.encode(family);
        String css = new String(download(address, 32000), StandardCharsets.UTF_8);
        Matcher file = Pattern.compile("url\\((https://fonts\\.gstatic\\.com/[A-Za-z0-9/_.-]+\\.ttf)\\)").matcher(css);
        if (!file.find()) throw new IllegalStateException("No supported font from Google Fonts");
        return download(file.group(1), 2 * 1024 * 1024);
    }

    private static byte[] download(String address, int limit) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(8000);
            if (connection.getResponseCode() != 200) throw new IllegalStateException("Download failed");
            try (InputStream stream = connection.getInputStream()) {
                return read(stream, limit);
            }
        } finally {
            connection.disconnect();
        }
    }

    static JSONObject request(String address, String token, String type, byte[] body) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(token == null ? 8000 : 60000);
            connection.setInstanceFollowRedirects(false);
            if (token != null) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", type);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream stream = connection.getOutputStream()) {
                    stream.write(body);
                }
            }
            if (connection.getResponseCode() != 200) throw new IllegalStateException("Request failed");
            try (InputStream stream = connection.getInputStream()) {
                return new JSONObject(new String(read(stream, 64 * 1024), StandardCharsets.UTF_8));
            }
        } finally {
            connection.disconnect();
        }
    }

    static byte[] read(InputStream stream, int limit) throws Exception {
        ByteArrayOutputStream result = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        int count;
        while ((count = stream.read(buffer)) != -1) {
            if (result.size() + count > limit) throw new IllegalStateException("Response too large");
            result.write(buffer, 0, count);
        }
        return result.toByteArray();
    }
}
