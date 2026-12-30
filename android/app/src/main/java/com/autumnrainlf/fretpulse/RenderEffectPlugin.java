package com.autumnrainlf.fretpulse;

import android.graphics.RenderEffect;
import android.graphics.Shader;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "RenderEffect")
public class RenderEffectPlugin extends Plugin {

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        int sdk = Build.VERSION.SDK_INT;
        boolean supportsS = sdk >= Build.VERSION_CODES.S;
        boolean crossWindowBlur = false;
        if (supportsS && getActivity() != null) {
            WindowManager wm = getActivity().getWindowManager();
            if (wm != null) {
                crossWindowBlur = wm.isCrossWindowBlurEnabled();
            }
        }
        JSObject ret = new JSObject();
        ret.put("available", supportsS);
        ret.put("sdkInt", sdk);
        ret.put("supportsContentBlur", supportsS);
        ret.put("supportsWindowBlur", supportsS);
        ret.put("crossWindowBlurEnabled", crossWindowBlur);
        call.resolve(ret);
    }

    @PluginMethod
    public void setWindowBackdropBlur(PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        final int radiusPx = Math.max(0, Math.min(120, call.getInt("radiusPx", 0)));

        if (getActivity() == null) {
            call.resolve();
            return;
        }

        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                Window window = getActivity().getWindow();
                if (window != null) {
                    if (enabled && radiusPx > 0) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND);
                        WindowManager.LayoutParams attrs = window.getAttributes();
                        attrs.setBlurBehindRadius(radiusPx);
                        window.setAttributes(attrs);
                        window.setBackgroundBlurRadius(radiusPx);
                    } else {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND);
                        WindowManager.LayoutParams attrs = window.getAttributes();
                        attrs.setBlurBehindRadius(0);
                        window.setAttributes(attrs);
                        window.setBackgroundBlurRadius(0);
                    }
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void setContentBlur(PluginCall call) {
        final float radiusPx = Math.max(0f, Math.min(60f, call.getFloat("radiusPx", 0f)));

        if (getActivity() == null || getBridge() == null) {
            call.resolve();
            return;
        }

        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                View webView = getBridge().getWebView();
                if (webView != null) {
                    if (radiusPx > 0.5f) {
                        webView.setRenderEffect(
                                RenderEffect.createBlurEffect(radiusPx, radiusPx, Shader.TileMode.CLAMP)
                        );
                    } else {
                        webView.setRenderEffect(null);
                    }
                }
            }
            call.resolve();
        });
    }
}
