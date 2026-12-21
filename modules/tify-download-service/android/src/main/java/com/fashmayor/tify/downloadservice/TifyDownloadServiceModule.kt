package com.fashmayor.tify.downloadservice

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TifyDownloadServiceModule : Module() {

  private var actionReceiver: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("TifyDownloadService")

    Events("onAction")

    OnCreate {
      val ctx = appContext.reactContext ?: return@OnCreate
      if (actionReceiver != null) return@OnCreate

      val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
          val action = intent?.getStringExtra(TifyDownloadForegroundService.EXTRA_USER_ACTION)
            ?: return
          sendEvent("onAction", mapOf("action" to action))
        }
      }

      try {
        ContextCompat.registerReceiver(
          ctx,
          receiver,
          IntentFilter(TifyDownloadForegroundService.ACTION_NOTIFY_ACTION),
          ContextCompat.RECEIVER_NOT_EXPORTED
        )
        actionReceiver = receiver
      } catch (_: Throwable) {
        actionReceiver = null
      }
    }

    OnDestroy {
      val ctx = appContext.reactContext
      val receiver = actionReceiver
      if (ctx != null && receiver != null) {
        try {
          ctx.unregisterReceiver(receiver)
        } catch (_: Throwable) {
          // ignore
        }
      }
      actionReceiver = null
    }

    AsyncFunction("startOrUpdate") { title: String, body: String, progress: Int, paused: Boolean ->
      val ctx = appContext.reactContext
      if (ctx != null) {
        val intent = Intent(ctx, TifyDownloadForegroundService::class.java).apply {
          action = TifyDownloadForegroundService.ACTION_START_OR_UPDATE
          putExtra(TifyDownloadForegroundService.EXTRA_TITLE, title)
          putExtra(TifyDownloadForegroundService.EXTRA_BODY, body)
          putExtra(TifyDownloadForegroundService.EXTRA_PROGRESS, progress)
          putExtra(TifyDownloadForegroundService.EXTRA_PAUSED, paused)
        }
        try {
          ContextCompat.startForegroundService(ctx, intent)
        } catch (_: Throwable) {
          // Android 12+ background start restrictions — ignore so JS never crashes.
        }
      }
    }

    AsyncFunction("stop") {
      val ctx = appContext.reactContext
      if (ctx != null && TifyDownloadForegroundService.running) {
        try {
          ctx.stopService(Intent(ctx, TifyDownloadForegroundService::class.java))
        } catch (_: Throwable) {
          // ignore
        }
      }
    }

    AsyncFunction("showCompleted") { title: String, body: String ->
      val ctx = appContext.reactContext
      if (ctx != null) {
        TifyDownloadForegroundService.showCompleted(ctx, title, body)
      }
    }

    Function("isRunning") {
      TifyDownloadForegroundService.running
    }

    Function("getAppIcon") {
      val ctx = appContext.reactContext ?: return@Function "light"
      val darkComp = ComponentName(ctx.packageName, "${ctx.packageName}.MainActivityDark")
      val state = ctx.packageManager.getComponentEnabledSetting(darkComp)
      if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) "dark" else "light"
    }

    AsyncFunction("setAppIcon") { mode: String ->
      val ctx = appContext.reactContext
      if (ctx != null) {
        try {
          val pm = ctx.packageManager
          val pkg = ctx.packageName
          val wantDark = mode == "dark"
          val enableComp = ComponentName(
            pkg,
            if (wantDark) "$pkg.MainActivityDark" else "$pkg.MainActivityLight"
          )
          val disableComp = ComponentName(
            pkg,
            if (wantDark) "$pkg.MainActivityLight" else "$pkg.MainActivityDark"
          )
          val enableState = pm.getComponentEnabledSetting(enableComp)
          val disableState = pm.getComponentEnabledSetting(disableComp)
          val alreadySet =
            enableState == PackageManager.COMPONENT_ENABLED_STATE_ENABLED &&
              disableState == PackageManager.COMPONENT_ENABLED_STATE_DISABLED

          if (!alreadySet) {
            // Enable the incoming alias FIRST so Android never sees 0 launcher activities.
            pm.setComponentEnabledSetting(
              enableComp,
              PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
              PackageManager.DONT_KILL_APP
            )
            pm.setComponentEnabledSetting(
              disableComp,
              PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
              PackageManager.DONT_KILL_APP
            )
          }
        } catch (_: Throwable) {
          // ignore so JS never crashes
        }
      }
    }
  }
}
