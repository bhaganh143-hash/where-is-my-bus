package in.whereismybus.wb;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

/**
 * Native Android Foreground Service for Passenger-Powered Live Bus Tracking.
 * PRIVACY MANDATE:
 * - Started ONLY after explicit passenger consent for a selected bus journey.
 * - Displays an always-visible foreground notification with an immediate "Stop Sharing" action.
 * - Stops immediately on user request or service stop call.
 */
public class PassengerTrackingForegroundService extends Service {
    public static final String CHANNEL_ID = "wimb_live_gps_channel";
    public static final int NOTIFICATION_ID = 7001;
    public static final String ACTION_START = "in.whereismybus.wb.ACTION_START_TRACKING";
    public static final String ACTION_STOP = "in.whereismybus.wb.ACTION_STOP_TRACKING";
    public static final String EXTRA_BUS_NAME = "busName";
    public static final String EXTRA_TRIP_ID = "tripId";

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        String busName = intent != null && intent.getStringExtra(EXTRA_BUS_NAME) != null
            ? intent.getStringExtra(EXTRA_BUS_NAME)
            : "Active Bus Journey";

        Notification notification = buildNotification(busName);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        return START_STICKY;
    }

    private Notification buildNotification(String busName) {
        Intent openIntent = new Intent(this, MainActivity.class);
        PendingIntent openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, PassengerTrackingForegroundService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("WHERE IS MY BUS? — Live Sharing Active")
            .setContentText("Sharing anonymized GPS for " + busName)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop Sharing", stopPending)
            .build();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Passenger Live Bus Tracking",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Visible while you explicitly share anonymized GPS for a bus journey.");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
