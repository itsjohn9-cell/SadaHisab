package sada.hisab;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "SadaCashSecurity";
    private static final String KEY_BLOCK_SCREENSHOTS = "block_screenshots";
    private BroadcastReceiver bankNotificationReceiver;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Apply saved screenshot protection preference (default: false -> screenshots allowed)
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean blockScreenshots = prefs.getBoolean(KEY_BLOCK_SCREENSHOTS, false);
        applyScreenshotBlocking(blockScreenshots);

        configureDarkSystemBars();

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(0xFF020617);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                );
                // adjustResize already shrinks the window above the soft keyboard; only reserve
                // bottom inset for navigation buttons when keyboard is closed to avoid double shrink.
                boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
                int bottomPad = imeVisible ? 0 : bars.bottom;
                v.setPadding(bars.left, bars.top, bars.right, bottomPad);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        // Expose native screenshot & notification listener bridge to web UI
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.addJavascriptInterface(new SecurityBridge(), "SadaNativeSecurity");
        }

        bankNotificationReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String text = intent != null ? intent.getStringExtra(NotificationListener.EXTRA_TEXT) : null;
                if (text != null && bridge != null && bridge.getWebView() != null) {
                    String escaped = JSONObject.quote(text);
                    runOnUiThread(() -> bridge.getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('sadacash-native-notification', { detail: { text: " + escaped + " } }));",
                        null
                    ));
                }
            }
        };

        IntentFilter filter = new IntentFilter(NotificationListener.ACTION_NEW_NOTIFICATION);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(bankNotificationReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(bankNotificationReceiver, filter);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            configureDarkSystemBars();
        }
    }

    @Override
    public void onDestroy() {
        if (bankNotificationReceiver != null) {
            try {
                unregisterReceiver(bankNotificationReceiver);
            } catch (Exception ignored) {
            }
        }
        super.onDestroy();
    }

    private void configureDarkSystemBars() {
        View decorView = getWindow().getDecorView();
        decorView.setBackgroundColor(0xFF020617);
        getWindow().setStatusBarColor(0xFF020617);
        getWindow().setNavigationBarColor(0xFF020617);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), decorView);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }

    private void applyScreenshotBlocking(boolean block) {
        runOnUiThread(() -> {
            if (block) {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            } else {
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
        });
    }

    public class SecurityBridge {
        @JavascriptInterface
        public void setBlockScreenshots(boolean block) {
            getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_BLOCK_SCREENSHOTS, block)
                .apply();
            applyScreenshotBlocking(block);
        }

        @JavascriptInterface
        public boolean isBlockScreenshotsEnabled() {
            return getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(KEY_BLOCK_SCREENSHOTS, false);
        }

        @JavascriptInterface
        public boolean hasNotificationListenerPermission() {
            return NotificationManagerCompat
                .getEnabledListenerPackages(MainActivity.this)
                .contains(getPackageName());
        }

        @JavascriptInterface
        public void openNotificationListenerSettings() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            });
        }

        @JavascriptInterface
        public String consumePendingNotifications() {
            SharedPreferences prefs = getSharedPreferences(NotificationListener.PREFS_NAME, Context.MODE_PRIVATE);
            String json = prefs.getString(NotificationListener.KEY_QUEUE, "[]");
            prefs.edit().putString(NotificationListener.KEY_QUEUE, "[]").apply();
            return json;
        }
    }
}

