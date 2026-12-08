package com.mikuledger.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle state) {
        registerPlugin(BackupFiles.class);
        super.onCreate(state);
    }
}
