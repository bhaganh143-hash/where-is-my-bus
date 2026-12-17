package in.whereismybus.wb;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * Native Android WorkManager Periodic Delta Synchronization Worker.
 * Runs on a 15-minute periodic target (subject to Android Doze & battery optimization).
 * Downloads only incremental changes since the last successful sync cursor.
 * Never erases existing local SQLite directory records when network or server fails.
 */
public class DeltaSyncWorker extends Worker {
    public static final String PREFS_NAME = "wimb_sync_prefs";
    public static final String KEY_LAST_SYNC = "last_sync_iso";
    public static final String KEY_LAST_DELTA_JSON = "last_delta_payload";
    public static final String INPUT_ENDPOINT = "syncEndpointUrl";
    public static final String INPUT_ANON_KEY = "anonKey";

    public DeltaSyncWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        String endpoint = getInputData().getString(INPUT_ENDPOINT);
        String anonKey = getInputData().getString(INPUT_ANON_KEY);

        if (endpoint == null || endpoint.isEmpty()) {
            // Supabase endpoint not yet configured; keep local SQLite intact and succeed cleanly.
            return Result.success();
        }

        SharedPreferences prefs = getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String lastSync = prefs.getString(KEY_LAST_SYNC, "1970-01-01T00:00:00.000Z");

        HttpURLConnection conn = null;
        try {
            String fullUrl = endpoint + "?since=" + URLEncoder.encode(lastSync, StandardCharsets.UTF_8.name());
            conn = (HttpURLConnection) new URL(fullUrl).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            if (anonKey != null && !anonKey.isEmpty()) {
                conn.setRequestProperty("apikey", anonKey);
                conn.setRequestProperty("Authorization", "Bearer " + anonKey);
            }

            int status = conn.getResponseCode();
            if (status >= 200 && status < 300) {
                BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
                reader.close();

                prefs.edit()
                    .putString(KEY_LAST_DELTA_JSON, sb.toString())
                    .putString(KEY_LAST_SYNC, java.time.Instant.now().toString())
                    .apply();
                return Result.success();
            }

            return Result.retry();
        } catch (Exception ex) {
            // Preserve existing offline cache; allow WorkManager exponential backoff retry.
            return Result.retry();
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }
}
