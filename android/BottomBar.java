package in.sitplanner.dueboard;

import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.widget.*;

final class BottomBar extends LinearLayout {
    private final MainActivity app;
    private final String[] keys={"todo","calendar","Materials","lock","offline"};
    private final String[] labels={"Tasks","Calendar","Materials","App lock","Offline"};
    private final TextView[] items=new TextView[5];

    int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}

    BottomBar(MainActivity app){
        super(app);
        this.app=app;
        setElevation(dp(8));
        setGravity(Gravity.CENTER_VERTICAL);
        setPadding(dp(4),0,dp(4),0);
        for(int i=0;i<keys.length;i++){
            final int index=i;
            TextView item=new TextView(app);
            items[i]=item;
            item.setGravity(Gravity.CENTER);
            item.setTextSize(12);
            item.setText(labels[i]);
            item.setFocusable(true);
            item.setCompoundDrawablePadding(dp(3));
            item.setOnClickListener(v->{
                if(app.lock.locked)return;
                if(index==4)app.docs.library();
                else if(index==3)app.lock.options();
                else app.dashboard.evaluateJavascript("window.androidNavigate?.('"+keys[index]+"')",null);
            });
            addView(item,new LayoutParams(0,dp(56),1));
        }
        update("Dueboard|todo|light|ready");
    }

    void update(String title){
        if(title==null || !title.startsWith("Dueboard|"))return;
        String[] parts=title.split("[|]");
        if(parts.length!=4)return;
        boolean dark=parts[2].equals("dark");
        setVisibility(parts[3].equals("busy")?GONE:VISIBLE);
        int surface=dark?0xff141e2e:Color.WHITE;
        setBackgroundColor(surface);
        app.root.setBackgroundColor(surface);
        app.getWindow().getDecorView().setSystemUiVisibility(dark?0:
            SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        int selectedInk=dark ? app.palette(android.R.color.system_accent1_200,0xffadcaff)
            : app.palette(android.R.color.system_accent1_700,0xff174cc9);
        int highlight=dark ? app.palette(android.R.color.system_accent1_800,0xff233f70)
            : app.palette(android.R.color.system_accent1_100,0xffe6efff);
        for(int i=0;i<items.length;i++){
            boolean selected=keys[i].equals(parts[1]);
            TextView item=items[i];
            item.setSelected(selected);
            int ink=selected?selectedInk:(dark?0xffc0cde0:0xff53647d);
            item.setTextColor(ink);
            item.setTypeface(Typeface.DEFAULT,selected?Typeface.BOLD:Typeface.NORMAL);
            GradientDrawable pill=new GradientDrawable();
            pill.setCornerRadius(dp(18));
            pill.setColor(selected?highlight:Color.TRANSPARENT);
            item.setBackground(pill);
            int id=getResources().getIdentifier("tab_"+i,"drawable",app.getPackageName());
            android.graphics.drawable.Drawable icon=app.getDrawable(id).mutate();
            icon.setTint(ink);
            item.setCompoundDrawablesWithIntrinsicBounds(null,icon,null,null);
        }
    }
}
