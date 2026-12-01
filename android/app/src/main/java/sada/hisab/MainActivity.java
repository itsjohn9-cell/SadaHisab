package sada.hisab;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "SadaCashSecurity";
    private static final String KEY_BLOCK_SCREENSHOTS = "block_screenshots";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Apply saved screenshot protection preference (default: false -> screenshots allowed)
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean blockScreenshots = prefs.getBoolean(KEY_BLOCK_SCREENSHOTS, false);
        applyScreenshotBlocking(blockScreenshots);

        // Configure dark system bars & protect WebView against camera notch / capacitive nav bar overlap
        View decorView = getWindow().getDecorView();
        decorView.setBackgroundColor(0xFF020617);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), decorView);
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(0xFF020617);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        // Expose native screenshot toggle to web settings UI
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.addJavascriptInterface(new SecurityBridge(), "SadaNativeSecurity");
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
    }
}

