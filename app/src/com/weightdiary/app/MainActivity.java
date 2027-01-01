package com.weightdiary.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;

public class MainActivity extends Activity {
    private static final int REQ_SAVE_AS = 101;
    private static final int REQ_LINK_NEW = 102;
    private static final int REQ_LINK_EXISTING = 103;
    private static final int REQ_OPEN = 104;
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private WebView web;
    private SharedPreferences prefs;
    private String pendingContent;
    private String pendingCb;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("app", MODE_PRIVATE);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(), "Native");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.onAndroidResume && window.onAndroidResume()", null);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.onAndroidBack && window.onAndroidBack()) ? 'handled' : 'no'",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if (value == null || !value.contains("handled")) finish();
                }
            });
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.evaluateJavascript("window.onAndroidPause && window.onAndroidPause()", null);
    }

    // ---------- helpers ----------
    private void callback(final String id, final boolean ok, final String data) {
        if (id == null) return;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                web.evaluateJavascript("window.__nativeCb(" + JSONObject.quote(id) + "," + ok + ","
                    + JSONObject.quote(data == null ? "" : data) + ")", null);
            }
        });
    }

    private File dataFile() { return new File(getFilesDir(), "data.json"); }

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        return bo.toByteArray();
    }

    private String readUri(Uri uri) throws Exception {
        byte[] b = readAll(getContentResolver().openInputStream(uri));
        return new String(b, UTF8);
    }

    private void writeUri(Uri uri, String content) throws Exception {
        OutputStream os;
        try {
            os = getContentResolver().openOutputStream(uri, "wt");
        } catch (Exception e) {
            os = getContentResolver().openOutputStream(uri, "w");
        }
        if (os == null) throw new Exception("cannot open file");
        os.write(content.getBytes(UTF8));
        os.flush();
        os.close();
    }

    private String displayName(Uri uri) {
        String name = null;
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return name != null ? name : uri.getLastPathSegment();
    }

    private String providerLabel(Uri uri) {
        String a = uri.getAuthority() == null ? "" : uri.getAuthority();
        if (a.contains("google.android.apps.docs")) return "Google Drive";
        if (a.contains("downloads")) return "@downloads";
        if (a.contains("externalstorage")) return "@storage";
        return a;
    }

    private void persist(Uri uri, int flags) {
        Uri old = linkedUri();
        if (old != null && !old.equals(uri)) {
            try {
                getContentResolver().releasePersistableUriPermission(old,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            } catch (Exception ignored) { }
        }
        int rw = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
        try {
            getContentResolver().takePersistableUriPermission(uri, rw);
        } catch (Exception e) {
            try {
                int f = flags & rw;
                if (f != 0) getContentResolver().takePersistableUriPermission(uri, f);
            } catch (Exception ignored) { }
        }
        prefs.edit().putString("linked_uri", uri.toString()).apply();
    }

    /** 앱을 다시 켠 뒤에도 쓸 수 있는 '영구 쓰기 권한'을 실제로 갖고 있는지 */
    private boolean hasPersistedWrite(Uri uri) {
        if (uri == null) return false;
        try {
            for (android.content.UriPermission p : getContentResolver().getPersistedUriPermissions()) {
                if (p.getUri().equals(uri) && p.isWritePermission()) return true;
            }
        } catch (Exception ignored) { }
        return false;
    }

    private static boolean isPermissionError(Exception e) {
        String m = String.valueOf(e.getMessage());
        return e instanceof SecurityException || m.contains("Permission Denial") || m.contains("ACTION_OPEN_DOCUMENT");
    }

    private Uri linkedUri() {
        String u = prefs.getString("linked_uri", null);
        return u == null ? null : Uri.parse(u);
    }

    private void startCreate(String filename, String mime, int req) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(mime);
        i.putExtra(Intent.EXTRA_TITLE, filename);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(i, req);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        final String cb = pendingCb;
        final String content = pendingContent;
        pendingCb = null;
        pendingContent = null;
        if (res != RESULT_OK || data == null || data.getData() == null) {
            callback(cb, false, "CANCELLED");
            return;
        }
        final Uri uri = data.getData();
        final int flags = data.getFlags();
        final int fReq = req;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    if (fReq == REQ_SAVE_AS) {
                        writeUri(uri, content);
                        callback(cb, true, displayName(uri) + " (" + providerLabel(uri) + ")");
                    } else if (fReq == REQ_LINK_NEW) {
                        persist(uri, flags);
                        writeUri(uri, content);
                        callback(cb, true, linkInfo());
                    } else if (fReq == REQ_LINK_EXISTING) {
                        persist(uri, flags);
                        callback(cb, true, readUri(uri));
                    } else if (fReq == REQ_OPEN) {
                        callback(cb, true, readUri(uri));
                    }
                } catch (Exception e) {
                    callback(cb, false, isPermissionError(e) ? "PERMISSION" : String.valueOf(e.getMessage()));
                }
            }
        }).start();
    }

    private String linkInfo() {
        Uri u = linkedUri();
        if (u == null) return "";
        return displayName(u) + " (" + providerLabel(u) + ")";
    }

    // ---------- JS bridge ----------
    public class Bridge {
        @JavascriptInterface
        public String load() {
            try {
                File f = dataFile();
                if (!f.exists()) return "";
                return new String(readAll(new FileInputStream(f)), UTF8);
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean save(String json) {
            try {
                File tmp = new File(getFilesDir(), "data.json.tmp");
                FileOutputStream fo = new FileOutputStream(tmp);
                fo.write(json.getBytes(UTF8));
                fo.getFD().sync();
                fo.close();
                File f = dataFile();
                if (f.exists()) {
                    File bak = new File(getFilesDir(), "data.json.bak");
                    bak.delete();
                    f.renameTo(bak);
                }
                return tmp.renameTo(f);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void saveAs(String filename, String mime, String content, String cb) {
            pendingContent = content;
            pendingCb = cb;
            startCreate(filename, mime, REQ_SAVE_AS);
        }

        /** Saves straight into the phone's Download folder (Android 10+). */
        @JavascriptInterface
        public String download(String filename, String mime, String content) {
            if (Build.VERSION.SDK_INT < 29) return "picker";
            try {
                ContentResolver cr = getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return "error:failed";
                OutputStream os = cr.openOutputStream(uri);
                os.write(content.getBytes(UTF8));
                os.close();
                return "ok:" + displayName(uri);
            } catch (Exception e) {
                return "error:" + e.getMessage();
            }
        }

        @JavascriptInterface
        public void linkNew(String filename, String mime, String content, String cb) {
            pendingContent = content;
            pendingCb = cb;
            startCreate(filename, mime, REQ_LINK_NEW);
        }

        @JavascriptInterface
        public void linkExisting(String cb) {
            pendingCb = cb;
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            startActivityForResult(i, REQ_LINK_EXISTING);
        }

        @JavascriptInterface
        public void openFile(String cb) {
            pendingCb = cb;
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            startActivityForResult(i, REQ_OPEN);
        }

        @JavascriptInterface
        public String appVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public String linkedName() {
            return linkInfo();
        }

        /** none: 연결 없음, ok: 정상, broken: 연결은 있으나 권한이 사라짐 */
        @JavascriptInterface
        public String linkStatus() {
            Uri u = linkedUri();
            if (u == null) return "none";
            return hasPersistedWrite(u) ? "ok" : "broken";
        }

        @JavascriptInterface
        public void unlink() {
            Uri u = linkedUri();
            if (u != null) {
                try {
                    getContentResolver().releasePersistableUriPermission(u,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                } catch (Exception ignored) { }
            }
            prefs.edit().remove("linked_uri").apply();
        }

        @JavascriptInterface
        public void writeLinked(final String content, final String cb) {
            final Uri u = linkedUri();
            if (u == null) { callback(cb, false, "NO_LINK"); return; }
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        writeUri(u, content);
                        callback(cb, true, linkInfo());
                    } catch (Exception e) {
                        callback(cb, false, isPermissionError(e) ? "PERMISSION" : String.valueOf(e.getMessage()));
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void readLinked(final String cb) {
            final Uri u = linkedUri();
            if (u == null) { callback(cb, false, "NO_LINK"); return; }
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        callback(cb, true, readUri(u));
                    } catch (Exception e) {
                        callback(cb, false, isPermissionError(e) ? "PERMISSION" : String.valueOf(e.getMessage()));
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void toast(final String msg) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show();
                }
            });
        }
    }
}
