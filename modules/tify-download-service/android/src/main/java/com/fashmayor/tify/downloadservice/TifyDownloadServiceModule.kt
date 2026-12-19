package com.fashmayor.tify.downloadservice

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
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
  }
}
