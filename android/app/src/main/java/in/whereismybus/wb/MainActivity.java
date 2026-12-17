package in.whereismybus.wb;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BusNativeBridgePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
