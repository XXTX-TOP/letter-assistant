import java.nio.file.*;
import java.awt.image.BufferedImage;
import javax.imageio.ImageIO;
import org.ofdrw.converter.ImageMaker;
import org.ofdrw.reader.OFDReader;

// Independent native Java reader. Input is the synthetic file saved by the installed editor.
public class ReadOFD {
    private static void check(boolean value, String problem) {
        if (!value) throw new IllegalStateException(problem);
    }

    public static void main(String[] args) throws Exception {
        check("github-hosted".equals(System.getenv("RUNNER_ENVIRONMENT")), "requires a hosted runner");
        Path dir = Paths.get(System.getenv("RUNNER_TEMP"), "linux-evidence");
        try (OFDReader reader = new OFDReader(dir.resolve("unsigned.ofd"))) {
            int pages = Integer.parseInt(Files.readString(dir.resolve("pages.txt")));
            check(!reader.hasSignature() && reader.getNumberOfPages() == pages, "unexpected signatures or pages");
            final int scale = 4;
            ImageMaker painter = new ImageMaker(reader, scale);
            for (int i = 0; i < pages; i++) {
                BufferedImage img = painter.makePage(i);
                check(img.getWidth() == scale * 210 && img.getHeight() == scale * 297, "not A4");
                int left = 0, right = 0, red = 0, ink = 0;
                for (int y = 0; y < img.getHeight(); y++) {
                    for (int x = 0; x < img.getWidth(); x++) {
                        int rgb = img.getRGB(x, y);
                        if ((rgb >>> 24) < 100) continue;
                        int r = rgb >> 16 & 255, g = rgb >> 8 & 255, b = rgb & 255;
                        if (r > 150 && g < 90 && b < 90) red++;
                        if (r > 155 || g > 155 || b > 155) continue;
                        if (y > 264 * scale && y < 275 * scale) {
                            if (x < 105 * scale) left++;
                            else right++;
                        } else if (y > 37 * scale && y < 262 * scale) {
                            ink++;
                        }
                    }
                }
                System.out.printf("Reader page %d: ink=%d red=%d footer left=%d right=%d%n", i+1,ink,red,left,right);
                ImageIO.write(img,"png",dir.resolve("render-"+(i+1)+".png").toFile());
                check(ink > 100 && (i != 0 || red > 100), "missing text or red head");
                check(i%2 == 0 ? left == 0 && right > 15 : right == 0 && left > 15, "wrong footer side");
            }
        }
    }
}
