package io.github.zukito1411.zukidraw;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String APP_PATH = "/app/";
    private static final String APP_URL = "https://" + ASSET_HOST + APP_PATH + "index.html";
    private static final int PICK_FILE = 31;
    static final int SAVE_EXPORT = 32;

    private WebView web;
    private ExportBridge exports;
    private ValueCallback<Uri[]> pendingImport;

    @Override
    public void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(34, 37, 33));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, windowInsets) -> {
                Insets safe = windowInsets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(34, 37, 33));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setTextZoom(100);
        exports = new ExportBridge(this, web);
        web.addJavascriptInterface(exports, "ZukiFiles");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // The bridge is available exclusively to our packaged, offline editor.
                return !isAppAsset(request.getUrl());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!"GET".equals(request.getMethod()) || !isAppAsset(url)) return rejected();
                String path = url.getPath().substring(APP_PATH.length());
                try {
                    return new WebResourceResponse(mimeFor(path), "UTF-8",
                        getAssets().open(path, AssetManager.ACCESS_STREAMING));
                } catch (IOException error) {
                    return rejected();
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingImport != null) pendingImport.onReceiveValue(null);
                pendingImport = callback;
                String mime = "*/*";
                for (String accepted : params.getAcceptTypes()) {
                    if (accepted.startsWith("image/")) {
                        mime = "image/*";
                        break;
                    }
                }
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime);
                try {
                    startActivityForResult(intent, PICK_FILE);
                } catch (ActivityNotFoundException error) {
                    callback.onReceiveValue(null);
                    pendingImport = null;
                }
                return true;
            }
        });

        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        web.loadUrl(APP_URL);
    }

    private static boolean isAppAsset(Uri url) {
        String path = url.getPath();
        return "https".equals(url.getScheme()) && ASSET_HOST.equals(url.getHost())
            && url.getPort() == -1 && url.getUserInfo() == null && path != null
            && path.startsWith(APP_PATH) && path.matches("/[a-zA-Z0-9/_.-]+") && !path.contains("..");
    }

    private static String mimeFor(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }

    private static WebResourceResponse rejected() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == PICK_FILE && pendingImport != null) {
            ValueCallback<Uri[]> callback = pendingImport;
            pendingImport = null;
            callback.onReceiveValue(uri == null ? null : new Uri[] {uri});
        } else if (request == SAVE_EXPORT && exports != null) {
            exports.finish(uri);
        }
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("typeof window.zukiBack === 'function' && window.zukiBack()", result -> {
            if (!"true".equals(result)) super.onBackPressed();
        });
    }

    @Override
    protected void onDestroy() {
        if (pendingImport != null) pendingImport.onReceiveValue(null);
        pendingImport = null;
        if (exports != null) exports.close();
        if (web != null) {
            web.removeJavascriptInterface("ZukiFiles");
            if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
