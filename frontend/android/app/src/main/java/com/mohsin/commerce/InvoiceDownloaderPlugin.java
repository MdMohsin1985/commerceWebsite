package com.mohsin.commerce;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "InvoiceDownloader")
public class InvoiceDownloaderPlugin extends Plugin {

    @PluginMethod
    public void savePdf(PluginCall call) {
        String rawFilename = call.getString("filename", "invoice.pdf");
        String base64 = call.getString("base64");

        if (base64 == null || base64.isEmpty()) {
            call.reject("Missing PDF data");
            return;
        }

        String safeFilename = rawFilename.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!safeFilename.toLowerCase().endsWith(".pdf")) {
            safeFilename = safeFilename + ".pdf";
        }

        byte[] pdfBytes;
        try {
            pdfBytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid base64 PDF payload", e);
            return;
        }

        try {
            Uri viewUri;
            String locationLabel;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeFilename);
                values.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (itemUri == null) {
                    call.reject("Failed to create file in Downloads");
                    return;
                }

                try (OutputStream out = resolver.openOutputStream(itemUri)) {
                    if (out == null) {
                        call.reject("Failed to open output stream for Downloads");
                        return;
                    }
                    out.write(pdfBytes);
                }

                values.clear();
                values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(itemUri, values, null, null);

                viewUri = itemUri;
                locationLabel = "Downloads/" + safeFilename;
            } else {
                File downloadsDir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (downloadsDir == null) {
                    downloadsDir = new File(getContext().getCacheDir(), "downloads");
                }
                if (!downloadsDir.exists() && !downloadsDir.mkdirs()) {
                    call.reject("Failed to create downloads directory");
                    return;
                }
                File outFile = new File(downloadsDir, safeFilename);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(pdfBytes);
                }
                MediaScannerConnection.scanFile(
                    getContext(),
                    new String[] { outFile.getAbsolutePath() },
                    new String[] { "application/pdf" },
                    null
                );
                viewUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    outFile
                );
                locationLabel = outFile.getAbsolutePath();
            }

            try {
                Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                viewIntent.setDataAndType(viewUri, "application/pdf");
                viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(viewIntent);
            } catch (Exception ignored) {
                // Keep download successful even when no PDF viewer app is installed
            }

            JSObject ret = new JSObject();
            ret.put("saved", true);
            ret.put("filename", safeFilename);
            ret.put("location", locationLabel);
            ret.put("uri", viewUri.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to save PDF: " + e.getMessage(), e);
        }
    }
}
