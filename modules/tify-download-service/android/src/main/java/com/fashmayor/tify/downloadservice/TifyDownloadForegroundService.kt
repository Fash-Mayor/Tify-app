package com.fashmayor.tify.downloadservice

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat

class TifyDownloadForegroundService : Service() {

  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    ensureChannels(this)
    try {
      val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Tify::DownloadWakeLock").apply {
        setReferenceCounted(false)
        // 30-minute safety timeout so a stuck task can never drain battery forever
        acquire(30 * 60 * 1000L)
      }
    } catch (_: Throwable) {
      wakeLock = null
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val action = intent?.action
    if (action == ACTION_STOP) {
      running = false
      try {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
      } catch (_: Throwable) {
        // ignore
      }
      stopSelf()
      return START_NOT_STICKY
    }

    ensureChannels(this)
    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Tify"
    val body = intent?.getStringExtra(EXTRA_BODY) ?: "Downloading audio…"
    val progress = intent?.getIntExtra(EXTRA_PROGRESS, 0) ?: 0
    val paused = intent?.getBooleanExtra(EXTRA_PAUSED, false) ?: false

    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val contentPendingIntent = launchIntent?.let {
      PendingIntent.getActivity(
        this,
        0,
        it,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      )
    }

    val pauseActionIntent = Intent(ACTION_NOTIFY_ACTION).apply {
      setPackage(packageName)
      putExtra(EXTRA_USER_ACTION, if (paused) "resume" else "pause")
    }
    val pausePendingIntent = PendingIntent.getBroadcast(
      this,
      1,
      pauseActionIntent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    val cancelActionIntent = Intent(ACTION_NOTIFY_ACTION).apply {
      setPackage(packageName)
      putExtra(EXTRA_USER_ACTION, "cancel")
    }
    val cancelPendingIntent = PendingIntent.getBroadcast(
      this,
      2,
      cancelActionIntent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    val notification = NotificationCompat.Builder(this, PROGRESS_CHANNEL_ID)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle(title)
      .setContentText(body)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setProgress(100, progress.coerceIn(0, 100), progress <= 0 && !paused)
      .setContentIntent(contentPendingIntent)
      .addAction(
        0,
        if (paused) "Resume" else "Pause all",
        pausePendingIntent
      )
      .addAction(
        0,
        "Cancel",
        cancelPendingIntent
      )
      .build()

    try {
      val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
      } else {
        0
      }
      ServiceCompat.startForeground(this, PROGRESS_NOTIF_ID, notification, fgType)
      running = true
    } catch (_: Throwable) {
      running = false
      stopSelf()
      return START_NOT_STICKY
    }

    return START_NOT_STICKY
  }

  override fun onDestroy() {
    running = false
    try {
      wakeLock?.let {
        if (it.isHeld) it.release()
      }
    } catch (_: Throwable) {
      // ignore
    }
    wakeLock = null
    super.onDestroy()
  }

  companion object {
    const val PROGRESS_CHANNEL_ID = "tify_download_progress"
    const val DONE_CHANNEL_ID = "tify_download_done"
    const val PROGRESS_NOTIF_ID = 4101

    const val ACTION_START_OR_UPDATE = "com.fashmayor.tify.START_OR_UPDATE"
    const val ACTION_STOP = "com.fashmayor.tify.STOP"
    const val ACTION_NOTIFY_ACTION = "com.fashmayor.tify.DOWNLOAD_ACTION"

    const val EXTRA_TITLE = "title"
    const val EXTRA_BODY = "body"
    const val EXTRA_PROGRESS = "progress"
    const val EXTRA_PAUSED = "paused"
    const val EXTRA_USER_ACTION = "action"

    @Volatile
    var running: Boolean = false

    fun ensureChannels(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        ?: return

      val progressChannel = NotificationChannel(
        PROGRESS_CHANNEL_ID,
        "Active downloads",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Shows progress while Tify downloads audio in the background."
        setShowBadge(false)
      }

      val doneChannel = NotificationChannel(
        DONE_CHANNEL_ID,
        "Completed downloads",
        NotificationManager.IMPORTANCE_DEFAULT
      ).apply {
        description = "Notifies when a track finishes downloading in the background."
      }

      manager.createNotificationChannel(progressChannel)
      manager.createNotificationChannel(doneChannel)
    }

    fun showCompleted(context: Context, title: String, body: String) {
      try {
        ensureChannels(context)
        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
        val pendingIntent = launchIntent?.let {
          PendingIntent.getActivity(
            context,
            3,
            it,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
          )
        }

        val notification = NotificationCompat.Builder(context, DONE_CHANNEL_ID)
          .setSmallIcon(android.R.drawable.stat_sys_download_done)
          .setContentTitle(title)
          .setContentText(body)
          .setAutoCancel(true)
          .setContentIntent(pendingIntent)
          .build()

        val id = (System.currentTimeMillis() % 100000).toInt() + 5000
        NotificationManagerCompat.from(context).notify(id, notification)
      } catch (_: Throwable) {
        // Missing POST_NOTIFICATIONS permission or OEM restriction — fail silently.
      }
    }
  }
}
