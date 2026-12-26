// Hosted synthetic fixture only: LaunchServices launch, kernel-observed exit.
// Do not replace a failed real fixture with open(1)'s launch status.
#import <AppKit/AppKit.h>
#import <dispatch/dispatch.h>
#include <sys/event.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#include <fcntl.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>

static __attribute__((noreturn)) void fail(const char *message) {
    fprintf(stderr, "UNVERIFIED: %s\n", message);
    exit(2);
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 4) fail("invalid synthetic launcher arguments");
        NSString *bundlePath = [[NSString stringWithUTF8String:argv[1]] stringByResolvingSymlinksInPath];
        NSString *directory = [[NSString stringWithUTF8String:argv[2]] stringByResolvingSymlinksInPath];
        if (!bundlePath || !directory || strcmp(directory.fileSystemRepresentation, argv[2]) != 0)
            fail("invalid fixture path");
        struct stat info;
        if (lstat(directory.fileSystemRepresentation, &info) != 0 || !S_ISDIR(info.st_mode) ||
            info.st_uid != getuid() || (info.st_mode & 077) != 0)
            fail("fixture directory is not private");
        BOOL probe = strcmp(argv[3], "probe") == 0;
        if (!probe && strcmp(argv[3], "real") != 0) fail("invalid fixture mode");
        NSURL *url = [NSURL fileURLWithPath:bundlePath isDirectory:YES];
        if (![[NSBundle bundleWithURL:url].bundleIdentifier isEqualToString:@"com.xxtx.letter-spotlight-test"])
            fail("unexpected fixture bundle identity");

        NSWorkspaceOpenConfiguration *configuration = [NSWorkspaceOpenConfiguration configuration];
        configuration.createsNewApplicationInstance = YES;
        configuration.allowsRunningApplicationSubstitution = NO;
        configuration.activates = NO;
        configuration.addsToRecentItems = NO;
        configuration.promptsUserIfNeeded = NO;
        configuration.arguments = @[probe ? @"--watch-exit-probe" : @"--real",
                                    @"--launch-proof-dir", directory];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 140 * NSEC_PER_SEC),
                       dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
            fail("LaunchServices fixture total timeout");
        });
        [[NSWorkspace sharedWorkspace] openApplicationAtURL:url configuration:configuration
                                          completionHandler:^(NSRunningApplication *application, NSError *error) {
            if (error || !application || application.processIdentifier <= 0 ||
                ![application.bundleIdentifier isEqualToString:@"com.xxtx.letter-spotlight-test"] ||
                ![application.bundleURL.path.stringByResolvingSymlinksInPath isEqualToString:bundlePath])
                fail("LaunchServices did not return the exact synthetic app");
            pid_t pid = application.processIdentifier;
            dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
                int queue = kqueue();
                if (queue < 0) fail("kernel exit watcher unavailable");
                struct kevent change, event;
                EV_SET(&change, (uintptr_t)pid, EVFILT_PROC, EV_ADD | EV_ONESHOT,
                       NOTE_EXIT | NOTE_EXITSTATUS, 0, NULL);
                if (kevent(queue, &change, 1, NULL, 0, NULL) != 0) {
                    close(queue);
                    fail("kernel cannot observe this app's actual exit status");
                }
                // Only permit indexing after the actual process exit watch is armed.
                NSString *gate = [directory stringByAppendingPathComponent:@"begin"];
                int fd = open(gate.fileSystemRepresentation,
                              O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0600);
                if (fd < 0) { close(queue); fail("cannot arm synthetic start gate"); }
                if (close(fd) != 0) { close(queue); fail("cannot close synthetic start gate"); }
                struct timespec limit = { .tv_sec = 120, .tv_nsec = 0 };
                int n = kevent(queue, NULL, 0, &event, 1, &limit);
                close(queue);
                if (n != 1 || event.ident != (uintptr_t)pid || event.filter != EVFILT_PROC ||
                    (event.flags & EV_ERROR) ||
                    (event.fflags & (NOTE_EXIT | NOTE_EXITSTATUS)) != (NOTE_EXIT | NOTE_EXITSTATUS))
                    fail("actual app exit status was not delivered");
                int status = (int)event.data;
                if (!WIFEXITED(status)) fail("synthetic app did not exit normally");
                int code = WEXITSTATUS(status);
                printf("KERNEL_EXIT_STATUS: %d\n", code);
                fflush(stdout);
                exit(code);
            });
        }];
        dispatch_main();
    }
}
