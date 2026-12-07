package io.github.zukito1411.zukidraw;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class ExportBridge {
    private static final int MAX_BYTES = 80 * 1024 * 1024;
    private static final int MAX_CHUNK = 360 * 1024;
    private final MainActivity activity;
    private final WebView web;
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private Export job;
    private boolean closed;

    private static final class Export {
        final String id = UUID.randomUUID().toString();
        final File file;
        final String title;
        final String mime;
        final int bytes;
        FileOutputStream output;
        int written;
        boolean choosing;

        Export(File cacheDir, String title, String mime, int bytes) throws IOException {
            this.title = title;
            this.mime = mime;
            this.bytes = bytes;
            file = File.createTempFile("zukidraw-export-", ".tmp", cacheDir);
            try {
                output = new FileOutputStream(file);
            } catch (IOException error) {
                file.delete();
                throw error;
            }
        }

        void stopWriting() throws IOException {
            FileOutputStream stream = output;
            output = null;
            if (stream != null) stream.close();
        }

        void clean() {
            try { stopWriting(); } catch (IOException ignored) {}
            file.delete();
        }
    }

    ExportBridge(MainActivity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        File[] files = activity.getCacheDir().listFiles((directory, name) -> name.startsWith("zukidraw-export-"));
        if (files != null) for (File file : files) file.delete();
    }

    private static String extension(String mime) {
        switch (mime) {
            case "image/png": return ".png";
            case "image/webp": return ".webp";
            case "image/jpeg": return ".jpg";
            case "application/json": return ".zukidraw";
            default: return "";
        }
    }

    @JavascriptInterface
    public synchronized String begin(String title, String mime, int bytes) {
        if (closed || job != null || title == null || mime == null || bytes <= 0 || bytes > MAX_BYTES) return "";
        String suffix = extension(mime);
        if (suffix.isEmpty() || !title.endsWith(suffix) || title.length() > 100 ||
            title.contains("/") || title.contains("\\") || title.startsWith(".")) return "";
        try {
            job = new Export(activity.getCacheDir(), title, mime, bytes);
            return job.id;
        } catch (IOException error) {
            return "";
        }
    }

    @JavascriptInterface
    public synchronized boolean append(String id, String chunk) {
        if (job == null || !job.id.equals(id) || job.output == null || chunk == null || chunk.length() > MAX_CHUNK) return false;
        try {
            byte[] bytes = Base64.decode(chunk, Base64.NO_WRAP);
            if (job.written + bytes.length > job.bytes) return false;
            job.output.write(bytes);
            job.written += bytes.length;
            return true;
        } catch (IOException | IllegalArgumentException error) {
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean chooseDestination(String id) {
        if (job == null || !job.id.equals(id) || job.output == null || job.bytes != job.written) return false;
        Export export = job;
        try { export.stopWriting(); } catch (IOException error) { return false; }
        export.choosing = true;
        activity.runOnUiThread(() -> {
            synchronized (ExportBridge.this) {
                if (closed || export != job) return;
            }
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(export.mime)
                .putExtra(Intent.EXTRA_TITLE, export.title);
            try {
                activity.startActivityForResult(intent, MainActivity.SAVE_EXPORT);
            } catch (RuntimeException error) {
                complete(export, "error");
            }
        });
        return true;
    }

    synchronized void finish(Uri uri) {
        Export export = job;
        if (export == null || !export.choosing || closed) return;
        if (uri == null) {
            complete(export, "cancelled");
            return;
        }
        writer.execute(() -> {
            try (FileInputStream input = new FileInputStream(export.file);
                 OutputStream output = activity.getContentResolver().openOutputStream(uri, "w")) {
                if (output == null) throw new IOException("Destination not writable");
                byte[] chunk = new byte[64 * 1024];
                for (int length; (length = input.read(chunk)) != -1;) output.write(chunk, 0, length);
                output.flush();
            } catch (IOException | RuntimeException error) {
                complete(export, "error");
                return;
            }
            complete(export, "saved");
        });
    }

    private void complete(Export export, String result) {
        synchronized (this) {
            if (export != job) return;
            job = null;
            export.clean();
        }
        activity.runOnUiThread(() -> {
            synchronized (ExportBridge.this) {
                if (closed) return;
            }
            web.evaluateJavascript("window.zukiExportResult(" + JSONObject.quote(export.id) + "," +
                JSONObject.quote(result) + ")", null);
        });
    }

    @JavascriptInterface
    public synchronized void discard(String id) {
        if (job != null && job.id.equals(id) && !job.choosing) {
            job.clean();
            job = null;
        }
    }

    synchronized void close() {
        closed = true;
        if (job != null) job.clean();
        job = null;
        writer.shutdownNow();
    }
}
