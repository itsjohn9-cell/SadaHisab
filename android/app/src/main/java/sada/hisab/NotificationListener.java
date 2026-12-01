package sada.hisab;

import android.app.Notification;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Passive banking & SMS notification listener (No READ_SMS permission needed).
 * Strictly drops OTP / verification messages before anything is stored.
 */
public class NotificationListener extends NotificationListenerService {
    public static final String PREFS_NAME = "SadaCashPendingNotifications";
    public static final String KEY_QUEUE = "pending_queue";
    public static final String KEY_RECENT_HASHES = "recent_hashes";
    public static final String ACTION_NEW_NOTIFICATION = "sada.hisab.BANK_NOTIFICATION";
    public static final String EXTRA_TEXT = "notification_text";

    private static final Set<String> MONITORED_PACKAGES = new HashSet<>(Arrays.asList(
        "com.google.android.apps.messaging",
        "com.samsung.android.messaging",
        "com.android.mms",
        "com.adcb.bank",
        "com.mashreq.neo",
        "com.bahl.mobilebanking",
        "com.sc.mobilebanking.pk",
        "com.nayapay.app",
        "pk.com.telenor.phoenix",
        "com.techlogix.mobilinkcustomer",
        "com.hbl.android.hblmobilebanking",
        "com.transferwise.android",
        "com.paypal.android.p2pmobile",
        "com.google.android.apps.walletnfcrel",
        "com.samsung.android.spay",
        "com.emiratesnbd.mobilebanking",
        "com.dib.android",
        "com.meezanbank.app",
        "com.sadapay.app"
    ));

    private static final Pattern OTP_PATTERN = Pattern.compile(
        "\\b(otp|one[ -]?time(?:[ -]?password|[ -]?passcode)?|verification code|security code|auth code|passcode|secret code|cvv|mpin|tpin|is your (?:verification )?code|code is \\d{4,8}|use (?:code|otp) \\d{4,8}|your (?:pin|code) is \\d+|valid for \\d+ min)\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern DO_NOT_SHARE_PATTERN = Pattern.compile(
        "\\bdo not share\\b",
        Pattern.CASE_INSENSITIVE
    );

    private static final Pattern FINANCE_PATTERN = Pattern.compile(
        "(\\b(AED\\.?|Dirhams?|Dhs\\.?|PKR\\.?|USD|GBP|SAR|Rs\\.?|dh)\\s*:?\\s*[0-9,]+|[0-9,]+\\.?[0-9]*\\s*(AED|Dhs|PKR|USD|Rs)\\b|debited|credited|spent|transaction|transferred|paid\\s+to|purchase\\s+of|withdrawn|charged)",
        Pattern.CASE_INSENSITIVE
    );

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || sbn.getNotification() == null) return;
        String pkg = sbn.getPackageName() != null ? sbn.getPackageName() : "";

        Bundle extras = sbn.getNotification().extras;
        if (extras == null) return;

        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (textCs == null || textCs.length() == 0) {
            textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
        }

        String title = titleCs != null ? titleCs.toString().trim() : "";
        String body = textCs != null ? textCs.toString().trim() : "";
        String combined = (title.isEmpty() ? body : title + ": " + body).trim();
        if (combined.length() < 8) return;

        boolean looksFinancial = FINANCE_PATTERN.matcher(combined).find();

        // Hard OTP firewall: reject immediately before persisting
        if (OTP_PATTERN.matcher(combined).find()) {
            return;
        }
        if (DO_NOT_SHARE_PATTERN.matcher(combined).find() && !looksFinancial) {
            return;
        }

        boolean isMonitoredApp = MONITORED_PACKAGES.contains(pkg.toLowerCase(Locale.ROOT));
        if (!isMonitoredApp && !looksFinancial) return;
        if (isMonitoredApp && pkg.contains("messaging") && !looksFinancial) return;

        enqueueCapturedNotification(this, pkg, combined, sbn.getPostTime());
    }

    public static synchronized void enqueueCapturedNotification(
        Context context,
        String packageName,
        String text,
        long timestampMs
    ) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String dedupeHash = Integer.toHexString((packageName + "|" + text).hashCode());

            JSONArray recent = new JSONArray(prefs.getString(KEY_RECENT_HASHES, "[]"));
            for (int i = 0; i < recent.length(); i++) {
                if (dedupeHash.equals(recent.optString(i))) {
                    return;
                }
            }
            recent.put(dedupeHash);
            if (recent.length() > 30) {
                JSONArray trimmed = new JSONArray();
                for (int i = recent.length() - 30; i < recent.length(); i++) {
                    trimmed.put(recent.optString(i));
                }
                recent = trimmed;
            }

            JSONArray queue = new JSONArray(prefs.getString(KEY_QUEUE, "[]"));
            JSONObject item = new JSONObject();
            item.put("packageName", packageName);
            item.put("text", text);
            item.put("timestamp", timestampMs > 0 ? timestampMs : System.currentTimeMillis());
            queue.put(item);

            if (queue.length() > 50) {
                JSONArray trimmedQueue = new JSONArray();
                for (int i = queue.length() - 50; i < queue.length(); i++) {
                    trimmedQueue.put(queue.opt(i));
                }
                queue = trimmedQueue;
            }

            prefs.edit()
                .putString(KEY_QUEUE, queue.toString())
                .putString(KEY_RECENT_HASHES, recent.toString())
                .apply();

            Intent broadcast = new Intent(ACTION_NEW_NOTIFICATION);
            broadcast.setPackage(context.getPackageName());
            broadcast.putExtra(EXTRA_TEXT, text);
            context.sendBroadcast(broadcast);
        } catch (Exception ignored) {
        }
    }
}
