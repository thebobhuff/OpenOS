package io.openos.bobos;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.view.View;

import java.util.Calendar;

final class WatchFace extends View {
    static final String[] NAMES = {"BobOS", "Meridian", "Observatory", "Relay", "Paper", "Caliber",
            "Regulator", "Pace", "Altitude", "Pip Terminal", "Star Raid", "Block Drop", "Jump Bit"};
    private static final int[] BACKGROUNDS = {0xff081119, 0xff112631, 0xff182837, 0xff101e25,
            0xffe3d8bd, 0xff201918, 0xffe2d2ad, 0xff122620, 0xff1b2437, 0xff0a2315,
            0xff12112f, 0xff23152a, 0xff1a2450};
    private static final int[] INKS = {0xff6cf5ff, 0xff6cf5ff, 0xffe9c387, 0xff76e0ff, 0xff34483d,
            0xffc57d58, 0xff534531, 0xff9df742, 0xfff0a887, 0xff9df76e, 0xff9cf5ff, 0xffeb83c9, 0xffffd846};
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final int face;
    private Calendar time = Calendar.getInstance();

    WatchFace(Context context, int face) {
        super(context);
        this.face = face;
    }

    static boolean analog(int face) { return face == 2 || face == 5 || face == 6; }
    static int ink(int face) { return INKS[face]; }
    static int background(int face) { return BACKGROUNDS[face]; }

    void update(Calendar value) {
        time = value;
        invalidate();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float size = Math.min(getWidth(), getHeight());
        canvas.translate(getWidth() / 2f, getHeight() / 2f);
        canvas.scale(size / 100, size / 100);
        paint.setColor(INKS[face]);
        paint.setStrokeWidth(.35f);
        int steps = face == 4 || face >= 9 ? 12 : 60;
        for (int index = 0; index < steps; index++) {
            canvas.save();
            canvas.rotate(index * 360f / steps);
            float start = index % 5 == 0 || steps == 12 ? -43 : -46;
            canvas.drawLine(0, start, 0, -47, paint);
            canvas.restore();
        }
        if (analog(face)) {
            paint.setTypeface(Typeface.create("serif", Typeface.BOLD));
            paint.setTextSize(7);
            paint.setTextAlign(Paint.Align.CENTER);
            canvas.drawText(face == 6 ? "XII" : "12", 0, -33, paint);
            canvas.drawText(face == 6 ? "III" : "3", 36, 2, paint);
            canvas.drawText(face == 6 ? "IX" : "9", -36, 2, paint);
            canvas.drawText("6", 0, 34, paint);
            if (face == 5 || face == 6) {
                paint.setStyle(Paint.Style.STROKE);
                canvas.drawCircle(-13, 12, 9, paint);
                canvas.drawCircle(15, 10, 6, paint);
                paint.setStyle(Paint.Style.FILL);
            }
            int seconds = time.get(Calendar.SECOND);
            int minutes = time.get(Calendar.MINUTE);
            hand(canvas, time.get(Calendar.HOUR) * 30 + minutes / 2f, 23, 1.3f, INKS[face]);
            hand(canvas, minutes * 6 + seconds / 10f, 33, .9f, INKS[face]);
            hand(canvas, seconds * 6, 36, .4f, 0xffed634a);
            canvas.drawCircle(0, 0, 1.5f, paint);
        } else if (face >= 9) {
            for (int block = 0; block < 9; block++) {
                float x = -21 + block * 5;
                float y = -28 + (block % (face - 7)) * 2;
                canvas.drawRect(x, y, x + 2, y + 2, paint);
            }
        } else if (face == 3 || face == 7 || face == 8) {
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1);
            canvas.drawArc(-42, -42, 42, 42, -90, time.get(Calendar.SECOND) * 6, false, paint);
            paint.setStyle(Paint.Style.FILL);
        }
    }

    private void hand(Canvas canvas, float angle, float length, float width, int color) {
        paint.setColor(color);
        paint.setStrokeWidth(width);
        canvas.save();
        canvas.rotate(angle);
        canvas.drawLine(0, 4, 0, -length, paint);
        canvas.restore();
    }
}
