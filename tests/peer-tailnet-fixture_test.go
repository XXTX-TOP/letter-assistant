// Build this fixture only in a temporary, checksum-pinned Tailscale source tree.
// It is never linked into the application or its companion process.
package tailfixture

import (
	"bufio"
	"fmt"
	"net"
	"net/http"
	"os"
	"testing"

	"tailscale.com/tstest/integration"
	"tailscale.com/tstest/integration/testcontrol"
)

func TestIsolatedTailnet(t *testing.T) {
	if os.Getenv("LETTER_TEST_NET") != "disposable" {
		t.Fatal("use the isolated test harness")
	}
	const address = "192.168.74.3"
	l, err := net.Listen("tcp4", address+":18371")
	if err != nil {
		t.Fatal("test network is not ready")
	}
	defer l.Close()
	quiet := func(string, ...any) {}
	control := &testcontrol.Server{
		Logf:             quiet,
		AllNodesSameUser: true,
		ExplicitBaseURL:  "http://" + l.Addr().String(),
		DERPMap:          integration.RunDERPAndSTUN(t, quiet, address),
	}
	httpd := &http.Server{Handler: control}
	defer httpd.Close()
	go httpd.Serve(l)
	fmt.Println("fixture ready")
	bufio.NewReader(os.Stdin).ReadByte()
}
