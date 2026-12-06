package io.openos.bobos;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.view.View;

final class MuseAvatar extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Shader shell = new LinearGradient(15, 25, 75, 85,
            new int[]{0xffb5fdff, 0xff62e7ee, 0xff337a96}, null, Shader.TileMode.CLAMP);

    MuseAvatar(Context context) {
        super(context);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        canvas.scale(getWidth() / 100f, getHeight() / 100f);
        paint.setColor(0xff2b5b64);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(1.3f);
        canvas.drawCircle(50, 50, 46, paint);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(0xff6cf5ff);
        paint.setStrokeWidth(5);
        paint.setStrokeCap(Paint.Cap.ROUND);
        canvas.drawLine(48, 34, 43, 15, paint);
        paint.setColor(0xfffaf145);
        canvas.drawCircle(43, 15, 5, paint);
        paint.setShader(shell);
        canvas.drawRoundRect(15, 29, 85, 82, 24, 24, paint);
        paint.setShader(null);
        paint.setColor(0xff172d3a);
        canvas.drawRoundRect(24, 40, 76, 70, 15, 15, paint);
        paint.setColor(0xffb5fdff);
        canvas.drawCircle(39, 52, 4, paint);
        canvas.drawCircle(61, 52, 4, paint);
        paint.setStrokeWidth(2);
        canvas.drawArc(45, 56, 55, 63, 0, 180, false, paint);
    }
}
