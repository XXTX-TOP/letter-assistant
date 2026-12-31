#!/qa/busybox sh
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
if /bin/bash /qa/session.sh; then
    echo LA-DONE
else
    echo LA-FAIL desktop
fi
/qa/busybox sync
/qa/busybox poweroff -f
