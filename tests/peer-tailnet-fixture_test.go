// Build this fixture only in a temporary, checksum-pinned Tailscale source tree.
// It is never linked into the application or its companion process.
package tailfixture

import (
	"bufio"
	"fmt"
	"net"
	"net/http"
	"os"
	"strconv"
	"testing"
	"time"

	"tailscale.com/net/stun"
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
	port := control.DERPMap.Regions[1].Nodes[0].STUNPort
	if err := os.WriteFile("stun-port", []byte(strconv.Itoa(port)), 0600); err != nil {
		t.Fatal("cannot share the isolated STUN port")
	}
	httpd := &http.Server{Handler: control}
	defer httpd.Close()
	go httpd.Serve(l)
	fmt.Println("fixture ready")
	bufio.NewReader(os.Stdin).ReadByte()
}

// Check the private fixture independently of both tailscaled and netcheck.
// Only a matching transaction and the expected translated endpoint count.
func TestMappedAddress(t *testing.T) {
	if os.Getenv("LETTER_TEST_NET") != "disposable" {
		t.Fatal("use the isolated test harness")
	}
	c, err := net.DialTimeout("udp4", "192.168.74.3:"+os.Getenv("LETTER_TEST_PORT"), 2*time.Second)
	if err != nil {
		t.Fatal("test coordinator is unreachable")
	}
	defer c.Close()
	c.SetDeadline(time.Now().Add(3 * time.Second))
	id := stun.NewTxID()
	if _, err := c.Write(stun.Request(id)); err != nil {
		t.Fatal("cannot send to isolated STUN")
	}
	var b [1024]byte
	n, err := c.Read(b[:])
	if err != nil {
		t.Fatal("no response from isolated STUN")
	}
	got, addr, err := stun.ParseResponse(b[:n])
	if err != nil || got != id || addr.Addr().String() != os.Getenv("LETTER_TEST_ADDRESS") {
		t.Fatal("expected router did not translate the endpoint")
	}
}
