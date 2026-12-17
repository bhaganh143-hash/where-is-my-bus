package in.whereismybus.wb;

import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.TimeUnit;

/**
 * Capacitor Plugin Bridge connecting the React app to native Android
 * Foreground GPS Service and WorkManager 15-Minute Periodic Delta Sync.
 */
@CapacitorPlugin(name = "BusNativeBridge")
public class BusNativeBridgePlugin extends Plugin {
    private static final String PERIODIC_SYNC_WORK_NAME = "wimb_periodic_delta_sync";

    @PluginMethod
    public void startForegroundGpsTracking(PluginCall call) {
        Context ctx = getContext();
        String busName = call.getString("busName", "Active Bus");
        String tripId = call.getString("tripId", "");

        Intent serviceIntent = new Intent(ctx, PassengerTrackingForegroundService.class);
        serviceIntent.setAction(PassengerTrackingForegroundService.ACTION_START);
        serviceIntent.putExtra(PassengerTrackingForegroundService.EXTRA_BUS_NAME, busName);
        serviceIntent.putExtra(PassengerTrackingForegroundService.EXTRA_TRIP_ID, tripId);

        ContextCompat.startForegroundService(ctx, serviceIntent);

        JSObject ret = new JSObject();
        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopForegroundGpsTracking(PluginCall call) {
        Context ctx = getContext();
        Intent stopIntent = new Intent(ctx, PassengerTrackingForegroundService.class);
        stopIntent.setAction(PassengerTrackingForegroundService.ACTION_STOP);
        ctx.startService(stopIntent);

        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void schedulePeriodicDeltaSync(PluginCall call) {
        int requestedMinutes = call.getInt("intervalMinutes", 15);
        int intervalMinutes = Math.max(15, requestedMinutes); // Android WorkManager minimum is 15 min
        String endpoint = call.getString("syncEndpointUrl", "");
        String anonKey = call.getString("anonKey", "");

        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();

        Data input = new Data.Builder()
            .putString(DeltaSyncWorker.INPUT_ENDPOINT, endpoint)
            .putString(DeltaSyncWorker.INPUT_ANON_KEY, anonKey)
            .build();

        PeriodicWorkRequest workRequest = new PeriodicWorkRequest.Builder(
            DeltaSyncWorker.class,
            intervalMinutes,
            TimeUnit.MINUTES
        )
            .setConstraints(constraints)
            .setInputData(input)
            .build();

        WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork(
            PERIODIC_SYNC_WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            workRequest
        );

        JSObject ret = new JSObject();
        ret.put("scheduled", true);
        ret.put("intervalMinutes", intervalMinutes);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestImmediateDeltaSync(PluginCall call) {
        String endpoint = call.getString("syncEndpointUrl", "");
        String anonKey = call.getString("anonKey", "");

        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();

        Data input = new Data.Builder()
            .putString(DeltaSyncWorker.INPUT_ENDPOINT, endpoint)
            .putString(DeltaSyncWorker.INPUT_ANON_KEY, anonKey)
            .build();

        OneTimeWorkRequest immediate = new OneTimeWorkRequest.Builder(DeltaSyncWorker.class)
            .setConstraints(constraints)
            .setInputData(input)
            .build();

        WorkManager.getInstance(getContext()).enqueue(immediate);

        JSObject ret = new JSObject();
        ret.put("enqueued", true);
        call.resolve(ret);
    }
}
